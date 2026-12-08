import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import type { AuditRecord } from '../../common/audit/audit-record';
import { AuditService } from '../../common/audit/audit.service';
import { findLiveSession } from '../../common/auth/live-session';
import { verifyServiceCredential } from '../../common/auth/service-credentials';
import { hashSessionToken } from '../../common/auth/session-token';
import { AuthorizationDecision } from '../../common/authorization-decision';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { UseCaseError } from '../../common/use-case/errors';
import { uuidv7 } from '../../common/use-case/uuid-v7';

/** Upper bound for one evaluation; past it the answer is Denied (fail closed). */
export const AUTHORIZE_TIMEOUT_MS = 3000;

export interface ServiceCredentials {
  clientId: string;
  clientSecret: string;
}

export const contextSchema = z
  .object({
    /** The signed-in user's session token, as the participating app received it from UC-ASS-03. */
    sessionToken: z.string().min(16).max(512),
    facilityId: z.string().uuid(),
    /** Permission code, e.g. `wah4c.chart.read`. */
    permission: z.string().min(1).max(100),
  })
  .strict();

export interface AuthorizationResult {
  decision: AuthorizationDecision;
  /** Points at the audit record of this decision. */
  decisionId: string;
}

/** Why a decision was Denied: a fixed code, audited only, never returned to the caller. */
class Deny extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

interface Evaluation {
  decision: AuthorizationDecision;
  reason?: string;
  userId?: string | null;
  sessionId?: string | null;
  permissionId?: string | null;
}

@Injectable()
export class AuthorizationService {
  private readonly logger = new Logger('UC-AGA-07');

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** Upper bound on one evaluation; past it the decision is Denied. Tests may shorten it. */
  timeoutMs = AUTHORIZE_TIMEOUT_MS;

  /**
   * UC-AGA-07 Authorize Service Access. Actors: WAH4C, WAH4H, WAH4PCE (external systems), with
   * their service credentials. Answers "may this signed-in user do this, at this facility?".
   *
   * Fails closed (rule 1): every check must pass for `Authorized`; any missing context, invalid or
   * expired session, Deactivated user, missing facility assignment, unknown permission, module not
   * Enabled, database error, timeout or audit-write failure gives `Denied`. Checks:
   *  1. the session is live, not superseded, its user not Deactivated, and it belongs to the
   *     calling service (sessions are per app);
   *  2. the facility is Active and the user has an Active assignment there;
   *  3. the permission exists and is active; if tied to a module, the module is active, belongs to
   *     the calling service (TODO(open-question): confirm), and is Enabled at that facility;
   *  4. effective permissions at THIS (user, facility) only (rule 6): from the user's live roles
   *     there (within valid_from / valid_until, role active) or a live Grant override, minus a
   *     live Revoke override.
   * TODO(inactive): Inactive users are authorized like Active ones until Inactive is defined.
   *
   * Returns only the decision and a decision id, never the permissions or the reason. Read-only on
   * the relational database (no session touch either); its only write is the audit record, written
   * directly (not through the outbox) for every decision. Invalid service credentials are not a
   * decision: they throw `Unauthenticated` (HTTP 401 in the API layer), audited Denied.
   */
  async authorizeServiceAccess(credentials: ServiceCredentials, input: unknown): Promise<AuthorizationResult> {
    const decisionId = uuidv7();
    const base = (service: { id: string | null; code?: string | null }): Omit<AuditRecord, 'outcome'> => ({
      occurred_at: new Date(),
      use_case_code: 'UC-AGA-07',
      action: 'AuthorizeServiceAccess',
      actor: { type: 'Service', id: service.id, code: service.code ?? null },
      target: null,
      facility_id: null,
      session_id: null,
      request_id: null,
      before: null,
      after: null,
    });

    // Service authentication comes first and is not a decision (401, not Denied).
    const verified = await this.authenticate(credentials).catch(() => undefined);
    if (!verified) {
      await this.audit.recordDirect({ ...base({ id: null }), outcome: 'Denied', reason: 'InvalidServiceCredentials', after: { decision_id: decisionId } });
      throw new UseCaseError('Unauthenticated', 'InvalidServiceCredentials');
    }
    const service = verified.serviceId;

    const parsed = contextSchema.safeParse(input);
    const facilityId = parsed.success ? parsed.data.facilityId : null;
    const permissionCode = parsed.success ? parsed.data.permission : null;

    let ev: Evaluation;
    if (!parsed.success) {
      ev = { decision: AuthorizationDecision.Denied, reason: 'MissingOrInvalidContext' };
    } else {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<Evaluation>((resolve) => {
        timer = setTimeout(() => resolve({ decision: AuthorizationDecision.Denied, reason: 'Timeout' }), this.timeoutMs);
      });
      ev = await Promise.race([this.evaluate(service, parsed.data), timeout]).finally(() => clearTimeout(timer));
    }

    const record: AuditRecord = {
      ...base({ id: service, code: verified.serviceCode }),
      outcome: ev.decision === AuthorizationDecision.Authorized ? 'Success' : 'Denied',
      target: { type: 'permission', id: ev.permissionId ?? null, code: permissionCode, user_id: ev.userId ?? null },
      facility_id: facilityId,
      session_id: ev.sessionId ?? null,
      after: { decision: ev.decision, decision_id: decisionId },
      ...(ev.reason ? { reason: ev.reason } : {}),
    };
    try {
      await this.audit.recordDirectOrThrow(record);
    } catch (e) {
      // No audit record, no permit (rule 1). Try once more to record the forced denial.
      this.logger.error(`audit write failed for decision ${decisionId}: ${(e as Error).message}`);
      await this.audit.recordDirect({ ...record, outcome: 'Denied', reason: 'AuditWriteFailed', after: { decision: AuthorizationDecision.Denied, decision_id: decisionId } });
      return { decision: AuthorizationDecision.Denied, decisionId };
    }
    return { decision: ev.decision, decisionId };
  }

  private async authenticate(c: ServiceCredentials): Promise<{ serviceId: string; serviceCode: string } | null> {
    if (!c || typeof c.clientId !== 'string' || typeof c.clientSecret !== 'string' || !c.clientId || !c.clientSecret) return null;
    if (c.clientId.length > 200 || c.clientSecret.length > 512) return null;
    return verifyServiceCredential(this.db, c.clientId, c.clientSecret);
  }

  /** Never throws: any error is a denial. */
  private async evaluate(serviceId: string, ctx: z.infer<typeof contextSchema>): Promise<Evaluation> {
    const seen: Evaluation = { decision: AuthorizationDecision.Denied };
    try {
      return await this.db
        .transaction()
        .setIsolationLevel('repeatable read')
        .setAccessMode('read only')
        .execute(async (tx) => {
          await this.check(tx, serviceId, ctx, seen);
          return { ...seen, decision: AuthorizationDecision.Authorized };
        });
    } catch (e) {
      if (e instanceof Deny) return { ...seen, decision: AuthorizationDecision.Denied, reason: e.reason };
      this.logger.error(`evaluation error: ${(e as Error).message}`);
      return { ...seen, decision: AuthorizationDecision.Denied, reason: 'EvaluationError' };
    }
  }

  private async check(tx: Tx, serviceId: string, ctx: z.infer<typeof contextSchema>, seen: Evaluation): Promise<void> {
    const live = await findLiveSession(tx, { tokenHash: hashSessionToken(ctx.sessionToken) });
    if (!live) throw new Deny('InvalidSession');
    seen.userId = live.principal.userId;
    seen.sessionId = live.principal.sessionId;
    if (live.principal.serviceId !== serviceId) throw new Deny('SessionNotForThisService');

    const facility = await tx.selectFrom('facilities').select('status').where('id', '=', ctx.facilityId).executeTakeFirst();
    if (!facility) throw new Deny('UnknownFacility');
    if (facility.status !== 'Active') throw new Deny('FacilityInactive');

    const uf = await tx
      .selectFrom('user_facilities')
      .select('id')
      .where('user_id', '=', live.principal.userId)
      .where('facility_id', '=', ctx.facilityId)
      .where('status', '=', 'Active')
      .executeTakeFirst();
    if (!uf) throw new Deny('NoFacilityAssignment');

    const perm = await tx
      .selectFrom('permissions as p')
      .leftJoin('modules as m', 'm.id', 'p.module_id')
      .select(['p.id', 'p.active', 'p.module_id', 'm.active as module_active', 'm.service_id as module_service_id'])
      .where('p.code', '=', ctx.permission)
      .executeTakeFirst();
    if (!perm || !perm.active) throw new Deny('UnknownPermission');
    seen.permissionId = perm.id;

    if (perm.module_id) {
      if (!perm.module_active) throw new Deny('ModuleInactive');
      if (perm.module_service_id !== serviceId) throw new Deny('ModuleOfAnotherService');
      const fm = await tx
        .selectFrom('facility_modules')
        .select('status')
        .where('facility_id', '=', ctx.facilityId)
        .where('module_id', '=', perm.module_id)
        .executeTakeFirst();
      if (fm?.status !== 'Enabled') throw new Deny('ModuleNotEnabled');
    }

    const overrides = await tx
      .selectFrom('assignment_permission_overrides')
      .select('override_type')
      .where('user_facility_id', '=', uf.id)
      .where('permission_id', '=', perm.id)
      .where('revoked_at', 'is', null)
      .where((eb) => eb.or([eb('valid_until', 'is', null), eb('valid_until', '>', sql<Date>`now()`)]))
      .execute();
    if (overrides.some((o) => o.override_type === 'Revoke')) throw new Deny('RevokedByOverride');
    if (overrides.some((o) => o.override_type === 'Grant')) return;

    const viaRole = await tx
      .selectFrom('access_assignments as a')
      .innerJoin('roles as r', 'r.id', 'a.role_id')
      .innerJoin('role_permissions as rp', 'rp.role_id', 'a.role_id')
      .select('a.id')
      .where('a.user_facility_id', '=', uf.id)
      .where('rp.permission_id', '=', perm.id)
      .where('r.active', '=', true)
      .where('a.revoked_at', 'is', null)
      .where('a.valid_from', '<=', sql<Date>`now()`)
      .where((eb) => eb.or([eb('a.valid_until', 'is', null), eb('a.valid_until', '>', sql<Date>`now()`)]))
      .executeTakeFirst();
    if (!viaRole) throw new Deny('PermissionNotGranted');
  }
}
