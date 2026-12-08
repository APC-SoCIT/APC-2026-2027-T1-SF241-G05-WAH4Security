import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';

const future = z.coerce.date().refine((d) => d.getTime() > Date.now(), { message: 'MustBeInFuture' });
const reason = z.string().trim().min(1).max(1000).optional();

export const changeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('AssignToFacility') }).strict(),
  z.object({ type: z.literal('EndFacilityAssignment') }).strict(),
  z.object({ type: z.literal('AddRole'), roleId: uuid(), validUntil: future.optional() }).strict(),
  z.object({ type: z.literal('RemoveRole'), roleId: uuid() }).strict(),
  z.object({ type: z.literal('GrantPermission'), permissionId: uuid(), reason, validUntil: future.optional() }).strict(),
  z.object({ type: z.literal('RevokePermission'), permissionId: uuid(), reason, validUntil: future.optional() }).strict(),
  z.object({ type: z.literal('RemoveOverride'), permissionId: uuid() }).strict(),
]);
export type AccessChange = z.infer<typeof changeSchema>;

export const assignSchema = z
  .object({
    userId: uuid(),
    /** Required for a Central Administrator. A Facility Administrator's facility always comes from their scope. */
    facilityId: uuid().optional(),
    changes: z.array(changeSchema).min(1).max(50),
    /**
     * Why (frontend: every access change asks for a reason, kept with who and when). Required for
     * direct changes; optional when fulfilling a request, which carries its own reason.
     */
    reason: z.string().trim().min(1).max(1000).optional(),
    /** Fulfils an Approved / ModifiedApproved request (rule 2). Central Administrators only. */
    sourceRequestId: uuid().optional(),
  })
  .strict();

/**
 * Changes a Facility Administrator may make directly (decision 14, widened 7 Dec 2026 to follow the
 * frontend: they may also remove access at their facility). Not EndFacilityAssignment: the frontend
 * keeps at least one role and offers "deactivate the account instead".
 */
const FACILITY_ADMIN_CHANGES = new Set<AccessChange['type']>(['AssignToFacility', 'AddRole', 'RemoveRole', 'GrantPermission', 'RevokePermission', 'RemoveOverride']);

export interface AccessAssigned {
  userId: string;
  facilityId: string;
  userFacilityId: string | null;
  fulfilledRequestId: string | null;
}

/** Key a change / request item compares on when fulfilling a request. */
const keyOf = (action: string, id: string | null) => `${action}:${id ?? ''}`;

@Injectable()
export class AccessAssignmentService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-AGA-02 Assign User Access. Actors: WAH Central Administrator (any facility), and a Facility
   * Administrator at their own facility within the allowlist (decision 14).
   *
   * Applies an ordered list of changes to one user at one facility, all or nothing: assign to /
   * end at the facility, add / remove roles, Grant / Revoke overrides, remove an override.
   *
   * Extra checks for a Facility Administrator (CLAUDE.md section 7), inside the transaction:
   *  - the facility is the one in their administrative assignment, never one from the input;
   *  - add (AssignToFacility, AddRole, GrantPermission) and remove (RemoveRole, RevokePermission,
   *    RemoveOverride of a Grant) access, never EndFacilityAssignment; afterwards the person must
   *    still hold at least one role there (frontend: "Pick at least one role, or deactivate");
   *  - every role added is on `facility_grantable_roles`, every Grant on `facility_grantable_permissions`;
   *    roles with an admin role scope (Super Admin / Facility Admin) are never granted here (C5);
   *  - the module of every permission involved (a role's permissions included) is Enabled there;
   *  - not their own access, nor any administrator's (they cannot touch admin scopes);
   *  - no request fulfilment.
   * Any failed check rejects the whole change and is audited Denied.
   *
   * With `sourceRequestId` (fulfilment, Central only): the request must be Approved or
   * ModifiedApproved, not yet fulfilled, for this facility and this user, and the changes must be
   * exactly its included items (plus AssignToFacility). fulfilled_at / fulfilled_by are set in the
   * same transaction, with a conditional update so a request is fulfilled at most once.
   */
  assignUserAccess(caller: UserCaller, input: unknown): Promise<AccessAssigned> {
    return runUseCase<AccessAssigned>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-02',
        action: 'AssignUserAccess',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'user', id: rawId(input, 'userId') },
        facilityId: rawId(input, 'facilityId'),
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const cmd = parseInput(assignSchema, input);
        const isFA = kind === 'FacilityAdministrator';

        // --- facility: from the scope for a Facility Administrator, never from the input ---
        let facilityId: string;
        if (isFA) {
          facilityId = actor.adminFacilityId!;
          if (cmd.facilityId && cmd.facilityId !== facilityId) throw forbidden('WrongFacility');
        } else {
          if (!cmd.facilityId) throw forbidden('FacilityRequired');
          facilityId = cmd.facilityId;
        }
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        ctx.setTarget({ type: 'user', id: cmd.userId });

        // TODO(open-question): may a Central Administrator change their own facility access? Refused for now.
        if (cmd.userId === actor.userId) throw forbidden('CannotChangeOwnAccess');

        const facility = await tx.selectFrom('facilities').select('status').where('id', '=', facilityId).executeTakeFirst();
        if (!facility) throw notFound('FacilityNotFound');
        if (facility.status !== 'Active') throw conflict('FacilityInactive');

        const user = await tx.selectFrom('users').select(['id', 'email', 'status']).where('id', '=', cmd.userId).forUpdate().executeTakeFirst();
        if (!user) throw notFound('UserNotFound');
        if (user.status === 'Deactivated') throw conflict('UserDeactivated');

        if (!cmd.sourceRequestId && !cmd.reason) throw invalid('InvalidInput', ['reason']);
        if (isFA) await checkFacilityAdministratorChanges(tx, facilityId, cmd.userId, cmd.changes, cmd.sourceRequestId);
        await refuseAdminRoles(tx, cmd.changes);

        const request = cmd.sourceRequestId ? await this.checkFulfilment(tx, cmd.sourceRequestId, facilityId, user, cmd.changes) : null;

        const before = await this.snapshot(tx, cmd.userId, facilityId);
        let userFacilityId = before.affiliation?.id ?? null;
        const source = cmd.sourceRequestId ?? null;
        const me = actor.userId;

        for (const change of cmd.changes) {
          if (change.type === 'AssignToFacility') {
            if (userFacilityId) throw conflict('AlreadyAssignedToFacility');
            userFacilityId = (
              await tx
                .insertInto('user_facilities')
                .values({ user_id: cmd.userId, facility_id: facilityId, started_by: me, source_request_id: source })
                .returning('id')
                .executeTakeFirstOrThrow()
            ).id;
            continue;
          }
          if (!userFacilityId) throw conflict('NotAssignedToFacility');
          const ufId = userFacilityId;

          switch (change.type) {
            case 'EndFacilityAssignment': {
              await tx.updateTable('access_assignments').set({ revoked_at: sql`now()`, revoked_by: me }).where('user_facility_id', '=', ufId).where('revoked_at', 'is', null).execute();
              await tx
                .updateTable('assignment_permission_overrides')
                .set({ revoked_at: sql`now()`, revoked_by: me })
                .where('user_facility_id', '=', ufId)
                .where('revoked_at', 'is', null)
                .execute();
              await tx.updateTable('user_facilities').set({ status: 'Ended', ended_at: sql`now()`, ended_by: me }).where('id', '=', ufId).execute();
              userFacilityId = null;
              break;
            }
            case 'AddRole': {
              await this.requireActive(tx, 'roles', change.roleId, 'Role');
              const live = await this.liveRole(tx, ufId, change.roleId);
              if (live) throw conflict('RoleAlreadyAssigned');
              await tx
                .insertInto('access_assignments')
                .values({ user_facility_id: ufId, role_id: change.roleId, valid_until: change.validUntil ?? null, granted_by: me, source_request_id: source })
                .execute();
              break;
            }
            case 'RemoveRole': {
              const live = await this.liveRole(tx, ufId, change.roleId);
              if (!live) throw notFound('RoleNotAssigned');
              await tx.updateTable('access_assignments').set({ revoked_at: sql`now()`, revoked_by: me }).where('id', '=', live.id).execute();
              break;
            }
            case 'GrantPermission':
            case 'RevokePermission': {
              await this.requireActive(tx, 'permissions', change.permissionId, 'Permission');
              if (await this.liveOverride(tx, ufId, change.permissionId)) throw conflict('OverrideAlreadyExists');
              await tx
                .insertInto('assignment_permission_overrides')
                .values({
                  user_facility_id: ufId,
                  permission_id: change.permissionId,
                  override_type: change.type === 'GrantPermission' ? 'Grant' : 'Revoke',
                  reason: change.reason ?? null,
                  valid_until: change.validUntil ?? null,
                  granted_by: me,
                  source_request_id: source,
                })
                .execute();
              break;
            }
            case 'RemoveOverride': {
              const live = await this.liveOverride(tx, ufId, change.permissionId);
              if (!live) throw notFound('OverrideNotFound');
              // Removing a Revoke gives access back: that is not a removal a Facility Admin may make.
              if (isFA && live.override_type === 'Revoke') throw forbidden('ChangeNotAllowedForFacilityAdministrator');
              await tx.updateTable('assignment_permission_overrides').set({ revoked_at: sql`now()`, revoked_by: me }).where('id', '=', live.id).execute();
              break;
            }
          }
        }

        if (isFA && userFacilityId) {
          const left = await tx.selectFrom('access_assignments').select('id').where('user_facility_id', '=', userFacilityId).where('revoked_at', 'is', null).executeTakeFirst();
          if (!left) throw forbidden('AtLeastOneRoleRequired');
        }

        if (request) {
          const done = await tx
            .updateTable('access_requests')
            .set({ fulfilled_at: sql`now()`, fulfilled_by: me })
            .where('id', '=', request)
            .where('fulfilled_at', 'is', null)
            .where('status', 'in', ['Approved', 'ModifiedApproved'])
            .returning('id')
            .executeTakeFirst();
          if (!done) throw conflict('RequestAlreadyFulfilled');
        }

        return {
          result: { userId: cmd.userId, facilityId, userFacilityId, fulfilledRequestId: request },
          audit: {
            target: { type: 'user', id: cmd.userId },
            facility_id: facilityId,
            session_id: actor.sessionId,
            request_id: request,
            before,
            after: { ...(await this.snapshot(tx, cmd.userId, facilityId)), changes: cmd.changes, reason: cmd.reason ?? null },
          },
        };
      },
    );
  }

  /** Fulfilment checks; returns the request id. The conditional update at the end makes it single-use. */
  private async checkFulfilment(
    tx: Tx,
    requestId: string,
    facilityId: string,
    user: { id: string; email: string },
    changes: AccessChange[],
  ): Promise<string> {
    const req = await tx
      .selectFrom('access_requests')
      .select(['id', 'facility_id', 'request_type', 'status', 'fulfilled_at'])
      .where('id', '=', requestId)
      .forUpdate()
      .executeTakeFirst();
    if (!req) throw notFound('RequestNotFound');
    if (req.status !== 'Approved' && req.status !== 'ModifiedApproved') throw conflict('RequestNotApproved');
    if (req.fulfilled_at) throw conflict('RequestAlreadyFulfilled');
    if (req.facility_id !== facilityId) throw forbidden('RequestForAnotherFacility');
    // TODO(open-question): may the approving Central Administrator also fulfil? Not restricted yet.

    const items = await tx
      .selectFrom('access_request_items')
      .select(['action', 'role_id', 'permission_id', 'target_user_id', 'proposed_email'])
      .where('request_id', '=', requestId)
      .where('included', '=', true)
      .execute();

    if (req.request_type === 'Onboarding') {
      const create = items.find((i) => i.action === 'CreateUser');
      if (!create || create.proposed_email?.toLowerCase() !== user.email.toLowerCase()) throw forbidden('RequestTargetMismatch');
    } else if (items.some((i) => i.target_user_id !== user.id)) {
      throw forbidden('RequestTargetMismatch');
    }
    if (changes.some((c) => c.type === 'EndFacilityAssignment')) throw forbidden('RequestItemsMismatch');

    const wanted = items.filter((i) => i.action !== 'CreateUser').map((i) => keyOf(i.action, i.role_id ?? i.permission_id));
    const given = changes
      .filter((c) => c.type !== 'AssignToFacility')
      .map((c) => keyOf(c.type, 'roleId' in c ? c.roleId : 'permissionId' in c ? c.permissionId : null));
    const same = wanted.length === given.length && [...wanted].sort().join() === [...given].sort().join();
    if (!same) throw forbidden('RequestItemsMismatch');
    return req.id;
  }

  private async requireActive(tx: Tx, table: 'roles' | 'permissions', id: string, what: 'Role' | 'Permission') {
    const row = await tx.selectFrom(table).select('active').where('id', '=', id).executeTakeFirst();
    if (!row) throw notFound(`${what}NotFound`);
    if (!row.active) throw conflict(`${what}Inactive`);
  }

  private liveRole(tx: Tx, ufId: string, roleId: string) {
    return tx
      .selectFrom('access_assignments')
      .select('id')
      .where('user_facility_id', '=', ufId)
      .where('role_id', '=', roleId)
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
  }

  private liveOverride(tx: Tx, ufId: string, permissionId: string) {
    return tx
      .selectFrom('assignment_permission_overrides')
      .select(['id', 'override_type'])
      .where('user_facility_id', '=', ufId)
      .where('permission_id', '=', permissionId)
      .where('revoked_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
  }

  /** The user's live access at one facility, for before/after audit snapshots. */
  private async snapshot(tx: Tx, userId: string, facilityId: string) {
    const affiliation =
      (await tx
        .selectFrom('user_facilities')
        .select(['id', 'status', 'started_at'])
        .where('user_id', '=', userId)
        .where('facility_id', '=', facilityId)
        .where('status', '=', 'Active')
        .forUpdate()
        .executeTakeFirst()) ?? null;
    if (!affiliation) return { affiliation: null, roles: [], overrides: [] };
    const roles = await tx
      .selectFrom('access_assignments')
      .select(['role_id', 'valid_until'])
      .where('user_facility_id', '=', affiliation.id)
      .where('revoked_at', 'is', null)
      .orderBy('role_id')
      .execute();
    const overrides = await tx
      .selectFrom('assignment_permission_overrides')
      .select(['permission_id', 'override_type', 'valid_until'])
      .where('user_facility_id', '=', affiliation.id)
      .where('revoked_at', 'is', null)
      .orderBy('permission_id')
      .execute();
    return { affiliation, roles, overrides };
  }
}

/** Decision 14 checks for a Facility Administrator caller (shared with UC-AGA-08 / UC-AGA-09). */
export async function checkFacilityAdministratorChanges(tx: Tx, facilityId: string, userId: string | null, changes: AccessChange[], sourceRequestId?: string) {
  if (sourceRequestId) throw forbidden('FulfilmentIsCentralOnly');
  const disallowed = changes.find((c) => !FACILITY_ADMIN_CHANGES.has(c.type));
  if (disallowed) throw forbidden('ChangeNotAllowedForFacilityAdministrator');

  if (userId) {
    const targetIsAdmin = await tx
      .selectFrom('administrative_assignments')
      .select('id')
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    if (targetIsAdmin) throw forbidden('TargetIsAdministrator');
  }

  const roleIds = changes.flatMap((c) => (c.type === 'AddRole' ? [c.roleId] : []));
  const permissionIds = changes.flatMap((c) => (c.type === 'GrantPermission' ? [c.permissionId] : []));

  if (roleIds.length) {
    const ok = await tx.selectFrom('facility_grantable_roles').select('role_id').where('facility_id', '=', facilityId).where('role_id', 'in', roleIds).execute();
    if (ok.length !== new Set(roleIds).size) throw forbidden('RoleNotGrantable');
  }
  if (permissionIds.length) {
    const ok = await tx
      .selectFrom('facility_grantable_permissions')
      .select('permission_id')
      .where('facility_id', '=', facilityId)
      .where('permission_id', 'in', permissionIds)
      .execute();
    if (ok.length !== new Set(permissionIds).size) throw forbidden('PermissionNotGrantable');
  }

  // Every permission involved: the granted ones and every active permission of each role.
  if (roleIds.length || permissionIds.length) {
    const involved = await tx
      .selectFrom('permissions as p')
      .leftJoin('facility_modules as fm', (j) => j.onRef('fm.module_id', '=', 'p.module_id').on('fm.facility_id', '=', facilityId))
      .select(['p.id', 'p.module_id', 'fm.status'])
      .where((eb) =>
        eb.or([
          ...(permissionIds.length ? [eb('p.id', 'in', permissionIds)] : []),
          ...(roleIds.length
            ? [eb('p.id', 'in', eb.selectFrom('role_permissions').select('permission_id').where('role_id', 'in', roleIds))]
            : []),
        ]),
      )
      .where('p.active', '=', true)
      .execute();
    if (involved.some((p) => p.module_id !== null && p.status !== 'Enabled')) throw forbidden('ModuleNotEnabled');
  }
}

/**
 * Roles whose role scope is Central or Facility (frontend "Super Admin" / "Facility Admin") carry
 * administrative authority, which comes only from administrative_assignments (C5: ops script).
 * They are never granted as ordinary facility roles.
 */
export async function refuseAdminRoles(tx: Tx, changes: { type: string; roleId?: string }[]): Promise<void> {
  const roleIds = changes.flatMap((c) => (c.type === 'AddRole' && c.roleId ? [c.roleId] : []));
  if (!roleIds.length) return;
  const admin = await tx.selectFrom('roles').select('id').where('id', 'in', roleIds).where('role_scope', '<>', 'Service').executeTakeFirst();
  if (admin) throw forbidden('AdminRoleNotAssignable');
}
