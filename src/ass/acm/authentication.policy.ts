/**
 * Sign-in policy values for UC-ASS-03 (and the wrong-current-password path of UC-ASS-01).
 *
 * Client answer, adopted 7 Dec 2026 (feat/frontend-rules; replaces decision 11's 5 tries / 15 min):
 * three wrong passwords in a row lock sign-in for 1 minute; after a lock ends, every further wrong
 * password locks it again for twice as long (1, 2, 4, 8 ... minutes). A successful sign-in (or an
 * account recovery) resets both the counter and the doubling. Locks clear on their own.
 *
 * TODO(lockout-cap): the client gave no ceiling. INTERIM cap of 24 hours so the doubling cannot
 * grow without bound; confirm with the lead developers.
 */
export const MAX_FAILED_ATTEMPTS = 3;
export const FIRST_LOCK_SECONDS = 60;
export const MAX_LOCK_SECONDS = 24 * 60 * 60;

export { SESSION_ABSOLUTE_HOURS, SESSION_IDLE_MINUTES } from '../../common/auth/session-policy';

/** Request-size limits: bound argon2 work per request and reject junk early. */
export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 1024;

/** Length of the n-th lock (n = 1, 2, ...): 60 s, 120 s, 240 s ... capped at MAX_LOCK_SECONDS. */
export function lockSeconds(lockNumber: number): number {
  const n = Math.max(1, Math.floor(lockNumber));
  if (n > 20) return MAX_LOCK_SECONDS; // 60 * 2^19 already exceeds the cap
  return Math.min(MAX_LOCK_SECONDS, FIRST_LOCK_SECONDS * 2 ** (n - 1));
}

export interface FailureState {
  failed_attempts: number;
  lockout_count: number;
}

/**
 * What one more wrong password does. After the first lock the counter is left one short of the
 * limit, so the next wrong password (once the lock has ended) locks again, twice as long.
 */
export function afterFailedAttempt(s: FailureState): { failed_attempts: number; lockout_count: number; lockSeconds: number | null } {
  const attempts = s.failed_attempts + 1;
  if (attempts < MAX_FAILED_ATTEMPTS) return { failed_attempts: attempts, lockout_count: s.lockout_count, lockSeconds: null };
  const locks = s.lockout_count + 1;
  return { failed_attempts: MAX_FAILED_ATTEMPTS - 1, lockout_count: locks, lockSeconds: lockSeconds(locks) };
}
