import { Inject, Injectable } from '@nestjs/common';
import { hash, verify } from 'argon2';
import { sql } from 'kysely';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { ARGON2_OPTIONS, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../../common/auth/password-policy';
import { DATABASE, type Database } from '../../common/database/database';
import { forbidden, UseCaseError } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { uuidv7 } from '../../common/use-case/uuid-v7';
import { maskDestination, OTP_DELIVERY, type OtpDelivery } from './otp-delivery';

/**
 * TODO(otp-policy): INTERIM values (no source fixes them). SRS 1.1/2.x only says "6-digit",
 * "time-bound" and "attempt-limited"; these are conservative defaults.
 */
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_MAX_PER_HOUR = 3;

export const startSchema = z
  .object({ email: z.string().trim().max(254).email(), channel: z.enum(['Email', 'Mobile']).default('Email') })
  .strict();
export const completeSchema = z
  .object({
    challengeId: uuid(),
    code: z.string().regex(/^[0-9]{6}$/),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .strict();

type Client = { ip: string | null; userAgent: string | null };

/** Reasons that must look exactly like success to the requester (no user enumeration). */
const SILENT = new Set(['UnknownEmail', 'AccountDeactivated', 'AccountPendingActivation', 'NoMobileNumber', 'RecoveryRateLimited']);

@Injectable()
export class RecoveryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(OTP_DELIVERY) private readonly delivery: OtpDelivery,
  ) {}

  /**
   * UC-ASS-02 Recover Account Access, step 1 of 2. Actor: WAH Service User (not signed in).
   *
   * Issues a 6-digit code (argon2id-hashed at rest, 10-minute expiry, 5 attempts) to the account's
   * email or mobile number, superseding any open recovery code. Always answers with a challenge id,
   * real or not, so the response never reveals whether the email exists, is Deactivated, has no
   * mobile number, or is rate limited (at most 3 codes per hour); those cases are audited Denied.
   */
  async startAccountRecovery(input: unknown, client?: Client): Promise<{ challengeId: string }> {
    try {
      return await runUseCase<{ challengeId: string }>(
        { db: this.db, audit: this.audit },
        { useCase: 'UC-ASS-02', action: 'StartAccountRecovery', actor: { type: 'User', id: null }, client },
        async (tx, ctx) => {
          const cmd = parseInput(startSchema, input);
          ctx.setTarget({ type: 'user', id: null, email: cmd.email });
          const user = await tx
            .selectFrom('users as u')
            .select(['u.id', 'u.email', 'u.status', 'u.mobile_number'])
            .where('u.email', '=', cmd.email)
            .forUpdate('u')
            .executeTakeFirst();
          if (!user) throw forbidden('UnknownEmail');
          ctx.setActor({ type: 'User', id: user.id });
          ctx.setTarget({ type: 'user', id: user.id, email: cmd.email });
          if (user.status === 'Deactivated') throw forbidden('AccountDeactivated');
          // A new account sets its first password with its activation link, never by recovery.
          if (user.status === 'PendingActivation') throw forbidden('AccountPendingActivation');
          const destination = cmd.channel === 'Email' ? user.email : user.mobile_number;
          if (!destination) throw forbidden('NoMobileNumber');

          const recent = await tx
            .selectFrom('verification_challenges')
            .select(sql<number>`count(*)::int`.as('n'))
            .where('user_id', '=', user.id)
            .where('purpose', '=', 'AccountRecovery')
            .where('created_at', '>', sql<Date>`now() - interval '1 hour'`)
            .executeTakeFirstOrThrow();
          if (recent.n >= OTP_MAX_PER_HOUR) throw forbidden('RecoveryRateLimited');

          const superseded = await tx
            .updateTable('verification_challenges')
            .set({ closed_at: sql`now()`, close_reason: 'Superseded' })
            .where('user_id', '=', user.id)
            .where('purpose', '=', 'AccountRecovery')
            .where('closed_at', 'is', null)
            .returning('id')
            .execute();

          const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
          const challenge = await tx
            .insertInto('verification_challenges')
            .values({
              user_id: user.id,
              purpose: 'AccountRecovery',
              channel: cmd.channel,
              destination,
              code_hash: await hash(code, ARGON2_OPTIONS),
              expires_at: sql`now() + make_interval(mins => ${OTP_TTL_MINUTES})`,
              max_attempts: OTP_MAX_ATTEMPTS,
            })
            .returning(['id', 'expires_at'])
            .executeTakeFirstOrThrow();
          await this.delivery.send({ channel: cmd.channel, destination, code, purpose: 'AccountRecovery', expiresAt: challenge.expires_at });

          return {
            result: { challengeId: challenge.id },
            audit: {
              target: { type: 'user', id: user.id },
              after: {
                challenge_id: challenge.id,
                channel: cmd.channel,
                destination: maskDestination(cmd.channel, destination),
                expires_at: challenge.expires_at,
                superseded_challenge_ids: superseded.map((s) => s.id),
              },
            },
          };
        },
      );
    } catch (e) {
      if (e instanceof UseCaseError && SILENT.has(e.code)) return { challengeId: uuidv7() };
      throw e;
    }
  }

  /**
   * UC-ASS-02 Recover Account Access, step 2 of 2.
   *
   * Checks the code against an open, unexpired challenge. A wrong code uses up an attempt (committed);
   * the last attempt closes the challenge. Any problem answers the same `InvalidOrExpiredCode`.
   * On success: new argon2id password, lockout cleared (this is how a locked-out user recovers),
   * challenge consumed, and every session of the user ended. Accounts created by UC-IAL-01 are
   * Pending Activation and set their first password with their activation link instead
   * (ActivationService); recovery refuses them like an unknown email.
   */
  completeAccountRecovery(input: unknown, client?: Client): Promise<{ userId: string }> {
    return runUseCase<{ userId: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-ASS-02',
        action: 'CompleteAccountRecovery',
        actor: { type: 'User', id: null },
        client,
        target: { type: 'verification_challenge', id: rawId(input, 'challengeId') },
      },
      async (tx, ctx) => {
        const cmd = parseInput(completeSchema, input);
        const ch = await tx
          .selectFrom('verification_challenges as v')
          .innerJoin('users as u', 'u.id', 'v.user_id')
          .select(['v.id', 'v.user_id', 'v.code_hash', 'v.attempts', 'v.max_attempts', 'u.status'])
          .select(sql<boolean>`v.closed_at IS NULL AND v.expires_at > now()`.as('open'))
          .where('v.id', '=', cmd.challengeId)
          .where('v.purpose', '=', 'AccountRecovery')
          .forUpdate('v')
          .executeTakeFirst();
        if (!ch) throw forbidden('InvalidOrExpiredCode');
        ctx.setActor({ type: 'User', id: ch.user_id });
        if (!ch.open || (ch.status !== 'Active' && ch.status !== 'Inactive')) throw forbidden('InvalidOrExpiredCode');

        if (!(await verify(ch.code_hash, cmd.code).catch(() => false))) {
          const attempts = ch.attempts + 1;
          const exhausted = attempts >= ch.max_attempts;
          await tx
            .updateTable('verification_challenges')
            .set({ attempts, ...(exhausted ? { closed_at: sql`now()`, close_reason: 'Exhausted' as const } : {}) })
            .where('id', '=', ch.id)
            .execute();
          return {
            deniedAfterCommit: forbidden('InvalidOrExpiredCode'),
            audit: { after: { attempts, exhausted }, target: { type: 'verification_challenge', id: ch.id, user_id: ch.user_id } },
          };
        }

        await tx.updateTable('verification_challenges').set({ closed_at: sql`now()`, close_reason: 'Consumed' }).where('id', '=', ch.id).execute();
        const passwordHash = await hash(cmd.newPassword, ARGON2_OPTIONS);
        const firstPassword = !(await tx.selectFrom('user_credentials').select('user_id').where('user_id', '=', ch.user_id).executeTakeFirst());
        await tx
          .insertInto('user_credentials')
          .values({ user_id: ch.user_id, password_hash: passwordHash })
          .onConflict((oc) =>
            oc.column('user_id').doUpdateSet({ password_hash: passwordHash, password_changed_at: sql`now()`, failed_attempts: 0, lockout_count: 0, locked_until: null }),
          )
          .execute();
        await tx.updateTable('users').set({ sessions_valid_after: sql`now()`, updated_at: sql`now()` }).where('id', '=', ch.user_id).execute();
        const ended = await tx
          .updateTable('user_sessions')
          .set({ revoked_at: sql`now()`, revoke_reason: 'AccountRecovered' })
          .where('user_id', '=', ch.user_id)
          .where('revoked_at', 'is', null)
          .returning('id')
          .execute();

        return {
          result: { userId: ch.user_id },
          audit: {
            target: { type: 'user', id: ch.user_id },
            after: { challenge_id: ch.id, password_reset: true, first_password: firstPassword, lockout_cleared: true, ended_session_ids: ended.map((s) => s.id) },
          },
        };
      },
    );
  }
}
