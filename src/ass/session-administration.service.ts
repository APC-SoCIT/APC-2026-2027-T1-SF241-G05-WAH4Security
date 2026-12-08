import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../common/database/database';
import { visibleFacilityIds } from '../common/scope/group-facilities';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { conflict, forbidden, notFound } from '../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../common/use-case/run-use-case';

export const terminateSchema = z
  .object({
    sessionId: uuid(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const listSchema = z.object({ userId: uuid().optional(), limit: z.number().int().min(1).max(500).default(100) }).strict();

export interface ActiveSessionView {
  id: string;
  userId: string;
  email: string;
  serviceCode: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  /** Device / browser and IP, as the client asked to see them (null for sessions before migration 11). */
  clientIp: string | null;
  userAgent: string | null;
}

@Injectable()
export class SessionAdministrationService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-ASS-04 Terminate Active Session. Actor: WAH Central Administrator.
   * Ends one live session immediately (revoked_at, revoked_by, reason). The token itself is never
   * shown or stored; sessions are identified by id.
   */
  terminateActiveSession(caller: UserCaller, input: unknown): Promise<{ sessionId: string; userId: string }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-ASS-04',
        action: 'TerminateActiveSession',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'session', id: rawId(input, 'sessionId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const facilityId = kind === 'FacilityAdministrator' ? actor.adminFacilityId! : null;
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        const cmd = parseInput(terminateSchema, input);

        const before = await tx
          .selectFrom('user_sessions')
          .select(['id', 'user_id', 'service_id', 'revoked_at', 'idle_expires_at', 'absolute_expires_at'])
          .select(sql<boolean>`revoked_at IS NULL AND idle_expires_at > now() AND absolute_expires_at > now()`.as('live'))
          .where('id', '=', cmd.sessionId)
          .forUpdate()
          .executeTakeFirst();
        if (!before) throw notFound('SessionNotFound');
        if (facilityId) await this.checkFacilityAdministrator(tx, facilityId, actor.userId, before.user_id);
        if (!before.live) throw conflict('SessionAlreadyEnded');

        const after = await tx
          .updateTable('user_sessions')
          .set({ revoked_at: sql`now()`, revoked_by: actor.userId, revoke_reason: `TerminatedByAdministrator${cmd.reason ? `: ${cmd.reason}` : ''}` })
          .where('id', '=', cmd.sessionId)
          .returning(['id', 'revoked_at', 'revoke_reason'])
          .executeTakeFirstOrThrow();

        return {
          result: { sessionId: before.id, userId: before.user_id },
          audit: { target: { type: 'session', id: before.id, user_id: before.user_id }, facility_id: facilityId, session_id: actor.sessionId, before, after },
        };
      },
    );
  }

  /**
   * A Facility Admin may end the sessions of people with live access at a facility of their own
   * WAH group (frontend: the Sessions page they can open lists and ends those sessions), but not
   * their own session (sign-out does that) nor another administrator's. Sessions they cannot see
   * look the same as missing ones.
   */
  private async checkFacilityAdministrator(tx: Tx, facilityId: string, actorUserId: string, targetUserId: string): Promise<void> {
    if (targetUserId === actorUserId) throw forbidden('UseSignOutForOwnSession');
    const visible = await visibleFacilityIds(tx, facilityId);
    const here = await tx
      .selectFrom('user_facilities')
      .select('id')
      .where('user_id', '=', targetUserId)
      .where('facility_id', 'in', visible)
      .where('status', '=', 'Active')
      .executeTakeFirst();
    if (!here) throw notFound('SessionNotFound');
    const admin = await tx.selectFrom('administrative_assignments').select('id').where('user_id', '=', targetUserId).where('revoked_at', 'is', null).executeTakeFirst();
    if (admin) throw forbidden('TargetIsAdministrator');
  }

  /**
   * UC-ASS-04 supporting query: lists live sessions so the administrator can pick one to end
   * (decision G4: each use case gets the reads its flow needs). Super Admin: every session.
   * Facility Admin: read-only, sessions of people with live access in their own WAH group
   * (frontend: group-wide visibility); they may also end those sessions (terminateActiveSession).
   * Refusals are audited; successful reads are not state changes and are not audited.
   */
  listActiveSessions(caller: UserCaller, input: unknown = {}): Promise<ActiveSessionView[]> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-ASS-04', action: 'ListActiveSessions', actor: { type: 'User', id: caller.userId }, client: caller.client },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const q = parseInput(listSchema, input);
        const visible = kind === 'FacilityAdministrator' ? await visibleFacilityIds(tx, actor.adminFacilityId!) : null;
        let query = tx
          .selectFrom('user_sessions as s')
          .innerJoin('users as u', 'u.id', 's.user_id')
          .leftJoin('participating_services as p', 'p.id', 's.service_id')
          .select([
            's.id',
            's.user_id as userId',
            'u.email',
            'p.code as serviceCode',
            's.created_at as createdAt',
            's.last_seen_at as lastSeenAt',
            's.idle_expires_at as idleExpiresAt',
            's.absolute_expires_at as absoluteExpiresAt',
            sql<string | null>`host(s.client_ip)`.as('clientIp'),
            's.user_agent as userAgent',
          ])
          .where('s.revoked_at', 'is', null)
          .where('s.idle_expires_at', '>', sql<Date>`now()`)
          .where('s.absolute_expires_at', '>', sql<Date>`now()`)
          .orderBy('s.last_seen_at', 'desc')
          .limit(q.limit);
        if (q.userId) query = query.where('s.user_id', '=', q.userId);
        if (visible) {
          query = query.where(({ exists, selectFrom }) =>
            exists(selectFrom('user_facilities as uf').select(sql`1`.as('x')).whereRef('uf.user_id', '=', 's.user_id').where('uf.status', '=', 'Active').where('uf.facility_id', 'in', visible)),
          );
        }
        return { readOnly: await query.execute() };
      },
    );
  }
}
