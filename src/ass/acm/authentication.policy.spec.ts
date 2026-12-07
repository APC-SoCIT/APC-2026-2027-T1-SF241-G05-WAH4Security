import { afterFailedAttempt, lockSeconds, MAX_LOCK_SECONDS } from './authentication.policy';

describe('sign-in lockout policy (client answer, 7 Dec 2026)', () => {
  it('locks on the 3rd wrong password for 1 minute', () => {
    expect(afterFailedAttempt({ failed_attempts: 0, lockout_count: 0 })).toEqual({ failed_attempts: 1, lockout_count: 0, lockSeconds: null });
    expect(afterFailedAttempt({ failed_attempts: 1, lockout_count: 0 })).toEqual({ failed_attempts: 2, lockout_count: 0, lockSeconds: null });
    expect(afterFailedAttempt({ failed_attempts: 2, lockout_count: 0 })).toEqual({ failed_attempts: 2, lockout_count: 1, lockSeconds: 60 });
  });

  it('locks again on the next wrong password after a lock, twice as long each time', () => {
    let s = { failed_attempts: 2, lockout_count: 1 };
    const seen: (number | null)[] = [];
    for (let i = 0; i < 4; i++) {
      const n = afterFailedAttempt(s);
      seen.push(n.lockSeconds);
      s = n;
    }
    expect(seen).toEqual([120, 240, 480, 960]);
  });

  it('caps the lock at 24 hours', () => {
    expect(lockSeconds(11)).toBe(60 * 1024);
    expect(lockSeconds(12)).toBe(MAX_LOCK_SECONDS);
    expect(lockSeconds(1000)).toBe(MAX_LOCK_SECONDS);
    expect(lockSeconds(0)).toBe(60);
  });
});
