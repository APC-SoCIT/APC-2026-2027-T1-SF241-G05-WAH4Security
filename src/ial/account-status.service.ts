import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database } from '../common/database/database';
import type { AccountStatus } from '../common/database/db.types';
import { loadActor, requireActor, SYSTEM, type SystemCaller, type UserCaller } from '../common/use-case/caller';
import { conflict, forbidden, notFound } from '../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../common/use-case/run-use-case';

/** Decision 10: Active accounts go Inactive after 51 consecutive days without a successful login. */
export const INACTIVITY_DAYS = 51;

const changeSchema = z
  .object({
    userId: uuid(),
    status: z.enum(['Active', 'Inactive', 'Deactivated']),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type ChangeUserAccountStatusInput = z.infer<typeof changeSchema>;

@Injectable()
export class AccountStatusService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-IAL-02 Change User Account Status. Actor: WAH Central Administrator.
   *
   * Moves an account between Active, Inactive and Deactivated. Deactivating ends all of the user's
   * live sessions in the same transaction (CLAUDE.md "Data and lifecycle"); reactivating clears
   * the deactivation fields. Accounts are never deleted.
   *
   * Conservative interim rule (TODO(account-status)): an administrator cannot change their own
   * status. This also guarantees the acting Central Administrator remains, so the last one can
   * never be deactivated.
   */
  changeUserAccountStatus(caller: UserCaller, input: unknown): Promise<{ userId: string; status: AccountStatus }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-IAL-02',
        action: 'ChangeUserAccountStatus',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'user', id: rawId(input, 'userId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(changeSchema, input);
        ctx.setTarget({ type: 'user', id: cmd.userId });
        if (cmd.userId === actor.userId) throw forbidden('CannotChangeOwnStatus');

        const before = await tx
          .selectFrom('users')
          .select(['id', 'status', 'status_changed_at', 'deactivated_at'])
          .where('id', '=', cmd.userId)
          .forUpdate()
          .executeTakeFirst();
        if (!before) throw notFound('UserNotFound');
        if (before.status === cmd.status) throw conflict('StatusUnchanged');

        const deactivating = cmd.status === 'Deactivated';
        const after = await tx
          .updateTable('users')
          .set({
            status: cmd.status,
            status_changed_at: sql`now()`,
            status_changed_by: actor.userId,
            deactivated_at: deactivating ? sql`now()` : null,
            deactivated_by: deactivating ? actor.userId : null,
            // Any session issued before now is no longer valid (belt and braces with the revoke below).
            ...(deactivating ? { sessions_valid_after: sql`now()` } : {}),
            updated_at: sql`now()`,
          })
          .where('id', '=', cmd.userId)
          .returning(['id', 'status', 'status_changed_at', 'deactivated_at'])
          .executeTakeFirstOrThrow();

        const ended = deactivating
          ? await tx
              .updateTable('user_sessions')
              .set({ revoked_at: sql`now()`, revoked_by: actor.userId, revoke_reason: 'AccountDeactivated' })
              .where('user_id', '=', cmd.userId)
              .where('revoked_at', 'is', null)
              .returning('id')
              .execute()
          : [];

        return {
          result: { userId: after.id, status: after.status },
          audit: {
            target: { type: 'user', id: cmd.userId },
            session_id: actor.sessionId,
            before,
            after: { ...after, ended_session_ids: ended.map((s) => s.id), reason: cmd.reason ?? null },
          },
        };
      },
    );
  }

  /**
   * UC-IAL-02, automated path (C9): the daily inactivity job. Moves every Active account whose last
   * successful login (or creation, if never signed in) is more than 51 days ago to Inactive, with
   * status_changed_by NULL and one audit record per account with actor type System.
   * Idempotent; safe to run more than once a day.
   *
   * TODO(scheduler): run daily via `pnpm ops:inactivity-job` from cron until an in-app scheduler exists.
   */
  applyInactivityRule(_caller: SystemCaller = SYSTEM, now: Date = new Date()): Promise<{ markedInactive: string[] }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-IAL-02', action: 'MarkInactiveAccounts', actor: { type: 'System', id: null } },
      async (tx) => {
        const rows = await tx
          .updateTable('users')
          .set({ status: 'Inactive', status_changed_at: sql`now()`, status_changed_by: null, updated_at: sql`now()` })
          .where('status', '=', 'Active')
          .where(sql<boolean>`coalesce(last_login_at, created_at) < ${now}::timestamptz - make_interval(days => ${INACTIVITY_DAYS})`)
          .returning(['id', 'last_login_at', 'created_at'])
          .execute();
        // One Success record per account, all in this transaction (the runner adds a summary record).
        for (const r of rows) {
          await this.audit.recordInTransaction(tx, {
            occurred_at: new Date(),
            use_case_code: 'UC-IAL-02',
            action: 'ChangeUserAccountStatus',
            outcome: 'Success',
            actor: { type: 'System', id: null },
            target: { type: 'user', id: r.id },
            facility_id: null,
            session_id: null,
            request_id: null,
            before: { status: 'Active', last_login_at: r.last_login_at, created_at: r.created_at },
            after: { status: 'Inactive' },
            reason: `NoLoginFor${INACTIVITY_DAYS}Days`,
          });
        }
        return {
          result: { markedInactive: rows.map((r) => r.id) },
          audit: { target: { type: 'job', id: null }, after: { marked_inactive: rows.length, as_of: now } },
        };
      },
    );
  }
}
