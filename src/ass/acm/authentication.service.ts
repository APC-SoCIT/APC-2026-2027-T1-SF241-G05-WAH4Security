import { Inject, Injectable } from '@nestjs/common';
import { hash, verify } from 'argon2';
import { sql } from 'kysely';
import { randomBytes } from 'node:crypto';
import type { AuditRecord } from '../../common/audit/audit-record';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, withTransaction } from '../../common/database/database';
import { afterFailedAttempt, SESSION_ABSOLUTE_HOURS, SESSION_IDLE_MINUTES } from './authentication.policy';
import { newSessionToken } from '../../common/auth/session-token';
import { isIP } from 'node:net';

/** Only a well-formed IPv4/IPv6 address is stored (the column is inet). */
const validIp = (ip: string | null): string | null => (ip && isIP(ip) ? ip : null);

const UC = 'UC-ASS-03';

export interface AuthenticateUserCommand {
  email: string;
  password: string;
  /** Participating app the session is for (WAH4C, WAH4H, WAH4PCE); null/absent = the portal. */
  serviceCode?: string | null;
  client: { ip: string | null; userAgent: string | null };
}

export type AuthenticateUserResult =
  | {
      outcome: 'Authenticated';
      /** The raw token. Returned once; only its hash is stored. Never log it. */
      token: string;
      sessionId: string;
      idleExpiresAt: Date;
      absoluteExpiresAt: Date;
    }
  /** Same answer for unknown email, wrong password and Deactivated account (no user enumeration). */
  | { outcome: 'InvalidCredentials' }
  /** SRS 2.x login screen: "indicates remaining lockout duration". */
  | { outcome: 'Locked'; retryAfterSeconds: number }
  | { outcome: 'UnknownService' };

/** Denials are decided inside the transaction and audited after it ends. */
type Denial = { result: AuthenticateUserResult; reason: string; userId: string | null };

@Injectable()
export class AuthenticationService {
  /** argon2id hash of a random secret, verified against when the email is unknown (timing). */
  private dummyHash?: Promise<string>;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-ASS-03 Authenticate User.
   *
   * Verifies the password (argon2id), enforces the lockout (3 wrong passwords -> 1 minute, doubling
   * for each further lock; see authentication.policy.ts), and issues a
   * session for the requested app, superseding the user's previous live session for that app
   * (one live session per user per app). Authentication grants no access to any service
   * function (rule 7): only UC-AGA-07 decides that.
   *
   * `Inactive` accounts may sign in (client answer, 7 Dec 2026) and stay Inactive.
   * A `PendingActivation` account has no password yet, so it gets the same InvalidCredentials
   * answer as an unknown email until the person uses their activation link.
   * The session records the client IP and user agent (device / browser) for UC-ASS-04 and OSO.
   * TODO(additional-auth): OTP "additional authentication" (SRS 1.1, verification_challenges) is
   * not built; the schema has no verification_challenges table yet.
   */
  async authenticateUser(cmd: AuthenticateUserCommand): Promise<AuthenticateUserResult> {
    const base = (outcome: AuditRecord['outcome'], userId: string | null) => ({
      occurred_at: new Date(),
      use_case_code: UC,
      action: 'AuthenticateUser',
      outcome,
      actor: { type: 'User' as const, id: userId },
      target: { type: 'user', id: userId, email: cmd.email },
      facility_id: null,
      request_id: null,
      before: null,
      client: { ip: cmd.client.ip, user_agent: cmd.client.userAgent },
    });

    let denial: Denial | undefined;
    let success: Extract<AuthenticateUserResult, { outcome: 'Authenticated' }>;
    try {
      const out = await withTransaction(this.db, async (tx) => {
        let serviceId: string | null = null;
        if (cmd.serviceCode) {
          const svc = await tx
            .selectFrom('participating_services')
            .select('id')
            .where('code', '=', cmd.serviceCode)
            .where('active', '=', true)
            .executeTakeFirst();
          if (!svc) return { denied: { result: { outcome: 'UnknownService' }, reason: 'UnknownService', userId: null } as Denial };
          serviceId = svc.id;
        }

        // Lock the credential row so concurrent attempts count failures exactly.
        const row = await tx
          .selectFrom('users as u')
          .innerJoin('user_credentials as c', 'c.user_id', 'u.id')
          .select([
            'u.id',
            'u.status',
            'c.password_hash',
            'c.failed_attempts',
            'c.lockout_count',
            sql<number | null>`ceil(extract(epoch from (c.locked_until - now())))`.as('lock_seconds_left'),
          ])
          .where('u.email', '=', cmd.email)
          .forUpdate('c')
          .executeTakeFirst();

        if (!row) {
          await verify(await this.getDummyHash(), cmd.password).catch(() => false); // equalise timing
          return { denied: { result: { outcome: 'InvalidCredentials' }, reason: 'UnknownEmail', userId: null } as Denial };
        }

        const lockLeft = Number(row.lock_seconds_left ?? 0);
        if (lockLeft > 0) {
          return { denied: { result: { outcome: 'Locked', retryAfterSeconds: lockLeft }, reason: 'AccountLocked', userId: row.id } as Denial };
        }

        const passwordOk = await verify(row.password_hash, cmd.password).catch(() => false);
        if (!passwordOk) {
          const next = afterFailedAttempt(row);
          await tx
            .updateTable('user_credentials')
            .set({
              failed_attempts: next.failed_attempts,
              lockout_count: next.lockout_count,
              locked_until: next.lockSeconds ? sql`now() + make_interval(secs => ${next.lockSeconds})` : null,
            })
            .where('user_id', '=', row.id)
            .execute();
          // The counter update must persist even though the attempt is denied, so this commits.
          return {
            denied: next.lockSeconds
              ? ({ result: { outcome: 'Locked', retryAfterSeconds: next.lockSeconds }, reason: 'WrongPasswordLockedOut', userId: row.id } as Denial)
              : ({ result: { outcome: 'InvalidCredentials' }, reason: 'WrongPassword', userId: row.id } as Denial),
          };
        }

        if (row.status === 'Deactivated') {
          return { denied: { result: { outcome: 'InvalidCredentials' }, reason: 'AccountDeactivated', userId: row.id } as Denial };
        }

        // Success.
        await tx.updateTable('user_credentials').set({ failed_attempts: 0, lockout_count: 0, locked_until: null }).where('user_id', '=', row.id).execute();
        await tx.updateTable('users').set({ last_login_at: sql`now()` }).where('id', '=', row.id).execute();

        const superseded = await tx
          .updateTable('user_sessions')
          .set({ revoked_at: sql`now()`, revoke_reason: 'Superseded' })
          .where('user_id', '=', row.id)
          .where((eb) => (serviceId === null ? eb('service_id', 'is', null) : eb('service_id', '=', serviceId)))
          .where('revoked_at', 'is', null)
          .returning('id')
          .execute();

        const { token, tokenHash } = newSessionToken();
        const session = await tx
          .insertInto('user_sessions')
          .values({
            user_id: row.id,
            service_id: serviceId,
            token_hash: tokenHash,
            client_ip: validIp(cmd.client.ip),
            user_agent: cmd.client.userAgent ? cmd.client.userAgent.slice(0, 512) : null,
            idle_expires_at: sql`now() + make_interval(mins => ${SESSION_IDLE_MINUTES})`,
            absolute_expires_at: sql`now() + make_interval(hours => ${SESSION_ABSOLUTE_HOURS})`,
          })
          .returning(['id', 'created_at', 'idle_expires_at', 'absolute_expires_at'])
          .executeTakeFirstOrThrow();

        await this.audit.recordInTransaction(tx, {
          ...base('Success', row.id),
          session_id: session.id,
          after: {
            session: { id: session.id, service_code: cmd.serviceCode ?? null, created_at: session.created_at, absolute_expires_at: session.absolute_expires_at },
            superseded_session_ids: superseded.map((s) => s.id),
            account_status: row.status,
          },
        });
        return {
          ok: {
            outcome: 'Authenticated' as const,
            token,
            sessionId: session.id,
            idleExpiresAt: session.idle_expires_at,
            absoluteExpiresAt: session.absolute_expires_at,
          },
        };
      });
      if ('denied' in out) denial = out.denied;
      else success = out.ok;
    } catch (e) {
      // Everything rolled back; still record the failure (rule 4), then let the error surface as 500.
      await this.audit.recordDirect({ ...base('Failure', null), session_id: null, after: null, reason: 'InternalError' });
      throw e;
    }

    if (denial) {
      await this.audit.recordDirect({ ...base('Denied', denial.userId), session_id: null, after: null, reason: denial.reason });
      return denial.result;
    }
    return success!;
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hash(randomBytes(32), { type: 2 /* argon2id */ });
    return this.dummyHash;
  }
}
