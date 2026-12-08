import { Inject, Injectable } from '@nestjs/common';
import { hash, verify } from 'argon2';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { ARGON2_OPTIONS, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../../common/auth/password-policy';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { forbidden, invalid } from '../../common/use-case/errors';
import { parseInput, runUseCase } from '../../common/use-case/run-use-case';
import { afterFailedAttempt } from './authentication.policy';

export const changeSchema = z
  .object({
    currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .strict();

export interface CredentialChanged {
  passwordChangedAt: Date;
  endedSessions: number;
}

@Injectable()
export class CredentialService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-ASS-01 Change Authentication Credential. Actor: WAH Service User (their own password only).
   *
   * Verifies the current password, then stores an argon2id hash of the new one. A wrong current
   * password counts toward the sign-in lockout (authentication.policy.ts) exactly like a failed sign-in, so a stolen
   * session cannot be used to guess the password; a locked account cannot change it until the
   * lock expires. On success every other live session of the user is ended (the current one
   * stays), and the counters reset. No password or hash is ever audited.
   */
  changeAuthenticationCredential(caller: UserCaller, input: unknown): Promise<CredentialChanged> {
    return runUseCase<CredentialChanged>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-ASS-01',
        action: 'ChangeAuthenticationCredential',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'user', id: caller.userId },
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'ServiceUser');
        const cmd = parseInput(changeSchema, input);

        const cred = await tx
          .selectFrom('user_credentials')
          .select([
            'password_hash',
            'failed_attempts',
            'lockout_count',
            sql<number | null>`ceil(extract(epoch from (locked_until - now())))`.as('lock_seconds_left'),
          ])
          .where('user_id', '=', actor.userId)
          .forUpdate()
          .executeTakeFirst();
        if (!cred) throw forbidden('NoPasswordCredential');
        if (Number(cred.lock_seconds_left ?? 0) > 0) throw forbidden('AccountLocked');

        if (!(await verify(cred.password_hash, cmd.currentPassword).catch(() => false))) {
          const next = afterFailedAttempt(cred);
          await tx
            .updateTable('user_credentials')
            .set({
              failed_attempts: next.failed_attempts,
              lockout_count: next.lockout_count,
              locked_until: next.lockSeconds ? sql`now() + make_interval(secs => ${next.lockSeconds})` : null,
            })
            .where('user_id', '=', actor.userId)
            .execute();
          return { deniedAfterCommit: forbidden(next.lockSeconds ? 'WrongCurrentPasswordLockedOut' : 'WrongCurrentPassword') };
        }
        if (await verify(cred.password_hash, cmd.newPassword).catch(() => false)) {
          throw invalid('NewPasswordSameAsCurrent', ['newPassword']);
        }

        const updated = await tx
          .updateTable('user_credentials')
          .set({
            password_hash: await hash(cmd.newPassword, ARGON2_OPTIONS),
            password_changed_at: sql`now()`,
            failed_attempts: 0,
            lockout_count: 0,
            locked_until: null,
          })
          .where('user_id', '=', actor.userId)
          .returning('password_changed_at')
          .executeTakeFirstOrThrow();
        const ended = await tx
          .updateTable('user_sessions')
          .set({ revoked_at: sql`now()`, revoked_by: actor.userId, revoke_reason: 'PasswordChanged' })
          .where('user_id', '=', actor.userId)
          .where('id', '<>', actor.sessionId)
          .where('revoked_at', 'is', null)
          .returning('id')
          .execute();

        return {
          result: { passwordChangedAt: updated.password_changed_at, endedSessions: ended.length },
          audit: {
            target: { type: 'user', id: actor.userId },
            session_id: actor.sessionId,
            before: null,
            after: { password_changed_at: updated.password_changed_at, ended_session_ids: ended.map((s) => s.id) },
          },
        };
      },
    );
  }
}
