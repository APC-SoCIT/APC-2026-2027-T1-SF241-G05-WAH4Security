import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, invalid, notFound, UseCaseError } from '../../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { ACTIVATION_DELIVERY, type ActivationDelivery, maskEmail } from '../../ial/activation-delivery';
import {
  createActivationLink,
  deliverActivationLink,
  displayNameOf,
  insertPendingUser,
  type IssuedLink,
  personFields,
  recordPolicyAcceptance,
} from '../../ial/person';
import { checkFacilityAdministratorChanges, refuseAdminRoles } from './access-assignment.service';

/** One person, as on the client's user creation form (frontend CreateUserInput). */
type Person = z.infer<z.ZodObject<typeof personFields>>;

export const onboardOneSchema = z
  .object({
    ...personFields,
    /** Required for a Super Admin; a Facility Admin's facility always comes from their scope. */
    facilityId: uuid().optional(),
    roleId: uuid(),
    /** DPS and TAC: the person accepts the Data Privacy Statement and the Terms and Conditions. */
    dps: z.literal(true),
    tac: z.literal(true),
  })
  .strict();

/** One row of the batch file (one worksheet per role category in the real workbook; parsed by the caller). */
export const batchRowSchema = z
  .object({
    ...personFields,
    /** The role's code or name, as written in the file (case ignored). */
    role: z.string().trim().min(1).max(100),
  })
  .strict();

export const batchSchema = z
  .object({
    facilityId: uuid().optional(),
    rows: z.array(z.unknown()).min(1).max(500),
    /** Everyone in the file accepted the DPS and TAC (frontend: the batch template implies both). */
    policiesAccepted: z.literal(true),
    /** Check the file only, change nothing (frontend "Check file" before "Onboard"). */
    validateOnly: z.boolean().default(false),
  })
  .strict();

export type OnboardOutcome = 'Created' | 'Reused';

export interface FacilityUserOnboarded {
  userId: string;
  facilityId: string;
  outcome: OnboardOutcome;
  /** Only for a new account: whether its activation link was delivered. */
  activationEmail: 'Sent' | 'Failed' | null;
}

export interface BatchRowIssue {
  /** Line in the file, the header being line 1. */
  line: number;
  /** Field names (or `row`) and fixed issue codes only, never values. */
  issues: string[];
}

export interface BatchValidation {
  valid: boolean;
  rows: { line: number; match: 'New' | 'Reuse' | null; issues: string[] }[];
}

export interface BatchOnboarded {
  facilityId: string;
  created: number;
  reused: number;
  failedActivationEmails: number;
  rows: { line: number; userId: string; outcome: OnboardOutcome; activationEmail: 'Sent' | 'Failed' | null }[];
}

interface Planned {
  line: number;
  person: Person;
  roleId: string;
  existing: { id: string } | null;
}

/**
 * UC-AGA-09 Onboard Facility User and UC-AGA-08 Batch Onboard Facility Users (UCDFD v10.7, as the
 * WAH4Security frontend implements them; the repository's UCD v10.4 has neither, so this module
 * follows the frontend's lib/onboarding.ts and store.tsx). Actors: Super Admin (any facility) and
 * Facility Admin (their own facility, allowlisted roles only, decision 14).
 *
 * Onboarding a person = account (UC-IAL-01 rules) + access at one facility with one role (UC-AGA-02
 * rules), in one transaction:
 *  - a new email: a Pending Activation account, DPS/TAC recorded, access granted, activation link
 *    sent last (a failed send leaves the account Pending with the link marked Failed);
 *  - an email that already has an account (AF-01): the account is reused and given access at this
 *    facility; no second account and no new activation link;
 *  - an account that already has access at this facility (EF-03): refused.
 * TODO(open-question): a Facility Admin learns that an email already has an account (the frontend
 * shows this); confirm that is acceptable for privacy.
 * TODO(uc-placement): the UCDs that define UC-AGA-08/09 are not in this repository; placed in
 * submodule 3.1 AMA beside UC-AGA-02 until they are.
 */
@Injectable()
export class FacilityUserOnboardingService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(ACTIVATION_DELIVERY) private readonly delivery: ActivationDelivery,
  ) {}

  /** UC-AGA-09 Onboard Facility User (one person). */
  onboardFacilityUser(caller: UserCaller, input: unknown): Promise<FacilityUserOnboarded> {
    return runUseCase<FacilityUserOnboarded>(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-AGA-09', action: 'OnboardFacilityUser', actor: { type: 'User', id: caller.userId }, client: caller.client, target: { type: 'user', id: null } },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const cmd = parseInput(onboardOneSchema, input);
        const facilityId = await resolveFacility(tx, kind, actor.adminFacilityId, cmd.facilityId);
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        ctx.setTarget({ type: 'user', id: null, email: cmd.email });

        await checkRoles(tx, kind, facilityId, [cmd.roleId]);
        const { dps: _d, tac: _t, facilityId: _f, roleId, ...person } = cmd;
        const existing = await findExisting(tx, person.email, facilityId, actor.userId, kind);
        const plan: Planned = { line: 2, person, roleId, existing };
        const [done] = await this.apply(tx, facilityId, actor.userId, [plan]);
        const r = done!;
        return {
          result: { userId: r.userId, facilityId, outcome: r.outcome, activationEmail: r.activationEmail },
          audit: {
            target: { type: 'user', id: r.userId },
            facility_id: facilityId,
            session_id: actor.sessionId,
            before: existing ? { account: 'Existing' } : null,
            after: {
              outcome: r.outcome,
              role_id: roleId,
              status: r.outcome === 'Created' ? 'PendingActivation' : undefined,
              policies_accepted: r.outcome === 'Created',
              activation_email: r.activationEmail,
              sent_to: r.outcome === 'Created' ? maskEmail(person.email) : undefined,
            },
          },
        };
      },
    );
  }

  /**
   * UC-AGA-08 Batch Onboard Facility Users. The caller parses the file (the real one is a workbook
   * with one worksheet per role category) and passes its rows; this checks them the way the
   * frontend's validateBatch does (fields, duplicates in the file, people who already have access
   * here, roles this facility can give) and then onboards everyone, all or nothing.
   * With `validateOnly` it only reports. A file with any issue is refused as `Invalid BatchInvalid`
   * whose `fields` are `rows.<line>.<field>:<IssueCode>` (no values).
   */
  batchOnboardFacilityUsers(caller: UserCaller, input: unknown): Promise<BatchOnboarded | BatchValidation> {
    return runUseCase<BatchOnboarded | BatchValidation>(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-AGA-08', action: 'BatchOnboardFacilityUsers', actor: { type: 'User', id: caller.userId }, client: caller.client, target: { type: 'facility', id: null } },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const cmd = parseInput(batchSchema, input);
        const facilityId = await resolveFacility(tx, kind, actor.adminFacilityId, cmd.facilityId);
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        ctx.setTarget({ type: 'facility', id: facilityId });

        const roles = await grantableRoles(tx, kind, facilityId);
        const validation: BatchValidation = { valid: true, rows: [] };
        const plans: Planned[] = [];
        const seen = new Map<string, number>();
        for (const [i, raw] of cmd.rows.entries()) {
          const line = i + 2;
          const issues: string[] = [];
          const parsed = batchRowSchema.safeParse(raw);
          if (!parsed.success) {
            for (const iss of parsed.error.issues) issues.push(`${iss.path.join('.') || 'row'}:${iss.path.length ? 'Invalid' : 'NotAnObject'}`);
            validation.rows.push({ line, match: null, issues: [...new Set(issues)] });
            continue;
          }
          const { role, ...person } = parsed.data;
          const roleId = roles.get(role.toLowerCase());
          if (!roleId) issues.push('role:NotGrantableHere');
          const firstLine = seen.get(person.email);
          if (firstLine) issues.push(`email:DuplicateInFile(line ${firstLine})`);
          else seen.set(person.email, line);
          let existing: { id: string } | null = null;
          try {
            existing = await findExisting(tx, person.email, facilityId, actor.userId, kind);
          } catch (e) {
            if (!(e instanceof UseCaseError)) throw e;
            issues.push(`email:${e.code}`);
          }
          validation.rows.push({ line, match: issues.length ? null : existing ? 'Reuse' : 'New', issues });
          if (!issues.length) plans.push({ line, person, roleId: roleId!, existing });
        }
        validation.valid = validation.rows.every((r) => r.issues.length === 0);
        if (cmd.validateOnly) return { readOnly: validation };
        if (!validation.valid) {
          throw invalid('BatchInvalid', validation.rows.flatMap((r) => r.issues.map((x) => `rows.${r.line}.${x}`)).slice(0, 200));
        }

        const done = await this.apply(tx, facilityId, actor.userId, plans);
        const created = done.filter((d) => d.outcome === 'Created').length;
        const failed = done.filter((d) => d.activationEmail === 'Failed').length;
        return {
          result: { facilityId, created, reused: done.length - created, failedActivationEmails: failed, rows: done },
          audit: {
            target: { type: 'facility', id: facilityId },
            facility_id: facilityId,
            session_id: actor.sessionId,
            after: { rows: done.length, created, reused: done.length - created, failed_activation_emails: failed, user_ids: done.map((d) => d.userId) },
          },
        };
      },
    );
  }

  /** Writes every planned person, then sends the activation links last (no email on a refusal). */
  private async apply(tx: Tx, facilityId: string, by: string, plans: Planned[]) {
    const out: { line: number; userId: string; outcome: OnboardOutcome; activationEmail: 'Sent' | 'Failed' | null }[] = [];
    const links: [number, IssuedLink][] = [];
    for (const p of plans) {
      let userId: string;
      if (p.existing) {
        userId = p.existing.id;
      } else {
        const user = await insertPendingUser(tx, { ...p.person, displayName: displayNameOf(p.person) }, by);
        await recordPolicyAcceptance(tx, user.id, by);
        userId = user.id;
        links.push([out.length, await createActivationLink(tx, { userId, sentTo: user.email, createdBy: by })]);
      }
      const uf = await tx
        .insertInto('user_facilities')
        .values({ user_id: userId, facility_id: facilityId, started_by: by })
        .returning('id')
        .executeTakeFirstOrThrow();
      await tx.insertInto('access_assignments').values({ user_facility_id: uf.id, role_id: p.roleId, granted_by: by }).execute();
      out.push({ line: p.line, userId, outcome: p.existing ? 'Reused' : 'Created', activationEmail: null });
    }
    for (const [i, link] of links) out[i]!.activationEmail = await deliverActivationLink(tx, this.delivery, link);
    return out;
  }
}

async function resolveFacility(tx: Tx, kind: string, adminFacilityId: string | null, given: string | undefined): Promise<string> {
  let facilityId: string;
  if (kind === 'FacilityAdministrator') {
    facilityId = adminFacilityId!;
    if (given && given !== facilityId) throw forbidden('WrongFacility');
  } else {
    if (!given) throw forbidden('FacilityRequired');
    facilityId = given;
  }
  const f = await tx.selectFrom('facilities').select('status').where('id', '=', facilityId).forUpdate().executeTakeFirst();
  if (!f) throw notFound('FacilityNotFound');
  if (f.status !== 'Active') throw conflict('FacilityInactive');
  return facilityId;
}

/** Role checks for the given role ids: active, not an admin role, and (Facility Admin) allowlisted with Enabled modules. */
async function checkRoles(tx: Tx, kind: string, facilityId: string, roleIds: string[]): Promise<void> {
  const rows = await tx.selectFrom('roles').select(['id', 'active']).where('id', 'in', roleIds).execute();
  if (rows.length !== new Set(roleIds).size) throw notFound('RoleNotFound');
  if (rows.some((r) => !r.active)) throw conflict('RoleInactive');
  const changes = roleIds.map((roleId) => ({ type: 'AddRole' as const, roleId }));
  await refuseAdminRoles(tx, changes);
  if (kind === 'FacilityAdministrator') await checkFacilityAdministratorChanges(tx, facilityId, null, [{ type: 'AssignToFacility' }, ...changes]);
}

/**
 * Roles the batch may name, by lower-cased code and name: active Service roles, and for a
 * Facility Admin only allowlisted ones whose modules are Enabled here.
 */
async function grantableRoles(tx: Tx, kind: string, facilityId: string): Promise<Map<string, string>> {
  let q = tx.selectFrom('roles as r').select(['r.id', 'r.code', 'r.name']).where('r.active', '=', true).where('r.role_scope', '=', 'Service');
  if (kind === 'FacilityAdministrator') {
    q = q
      .where('r.id', 'in', tx.selectFrom('facility_grantable_roles').select('role_id').where('facility_id', '=', facilityId))
      // No permission of the role may belong to a module that is not Enabled at the facility.
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('role_permissions as rp')
              .innerJoin('permissions as p', 'p.id', 'rp.permission_id')
              .leftJoin('facility_modules as fm', (j) => j.onRef('fm.module_id', '=', 'p.module_id').on('fm.facility_id', '=', facilityId))
              .select(sql`1`.as('x'))
              .whereRef('rp.role_id', '=', 'r.id')
              .where('p.active', '=', true)
              .where('p.module_id', 'is not', null)
              .where((eb) => eb.or([eb('fm.status', 'is', null), eb('fm.status', '<>', 'Enabled')])),
          ),
        ),
      );
  }
  const map = new Map<string, string>();
  for (const r of await q.execute()) {
    map.set(r.code.toLowerCase(), r.id);
    map.set(r.name.toLowerCase(), r.id);
  }
  return map;
}

/**
 * The existing account for an email, if any (AF-01). Refuses: the caller themself, an account that
 * already has access here (EF-03), a Deactivated account, and (Facility Admin) an administrator.
 */
async function findExisting(tx: Tx, email: string, facilityId: string, actorUserId: string, kind: string): Promise<{ id: string } | null> {
  const u = await tx.selectFrom('users').select(['id', 'status']).where('email', '=', email).forUpdate().executeTakeFirst();
  if (!u) return null;
  if (u.id === actorUserId) throw forbidden('CannotChangeOwnAccess');
  if (u.status === 'Deactivated') throw conflict('UserDeactivated');
  const here = await tx
    .selectFrom('user_facilities')
    .select('id')
    .where('user_id', '=', u.id)
    .where('facility_id', '=', facilityId)
    .where('status', '=', 'Active')
    .executeTakeFirst();
  if (here) throw conflict('AlreadyHasAccessAtFacility');
  if (kind === 'FacilityAdministrator') {
    const admin = await tx.selectFrom('administrative_assignments').select('id').where('user_id', '=', u.id).where('revoked_at', 'is', null).executeTakeFirst();
    if (admin) throw forbidden('TargetIsAdministrator');
  }
  return { id: u.id };
}
