/** UC-ASS-02 Recover Account Access. */
import { verify } from 'argon2';
import { OTP_DELIVERY, type OtpMessage } from '../../src/ass/acm/otp-delivery';
import { RecoveryService } from '../../src/ass/acm/recovery.service';
import { expectUseCaseError, type Harness, PASSWORD, startHarness } from '../support/use-case-harness';

const NEW = 'a recovered long passphrase';

describe('UC-ASS-02 Recover Account Access (integration)', () => {
  let h: Harness;
  let svc: RecoveryService;
  const sent: OtpMessage[] = [];
  beforeAll(async () => {
    h = await startHarness([{ provide: OTP_DELIVERY, useValue: { send: async (m: OtpMessage) => void sent.push(m) } }]);
    svc = h.get(RecoveryService);
  });
  afterAll(() => h.close());
  beforeEach(() => (sent.length = 0));

  const email = async (id: string) => (await h.pg.query(`SELECT email FROM users WHERE id = $1`, [id])).rows[0].email as string;
  const challenge = async (id: string) =>
    (await h.pg.query(`SELECT code_hash, attempts, closed_at, close_reason FROM verification_challenges WHERE id = $1`, [id])).rows[0];
  const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

  it('issues a hashed code, resets the password, clears the lockout, ends every session; no secret is stored or audited', async () => {
    const u = await h.fx.user();
    const s = await h.fx.session(u);
    await h.pg.query(`UPDATE user_credentials SET failed_attempts = 0, locked_until = now() + interval '15 minutes' WHERE user_id = $1`, [u]);

    const { challengeId } = await svc.startAccountRecovery({ email: await email(u) });
    expect(sent).toHaveLength(1);
    const code = sent[0]!.code;
    expect(code).toMatch(/^[0-9]{6}$/);
    const ch = await challenge(challengeId);
    expect(ch.code_hash).not.toContain(code);
    expect(await verify(ch.code_hash, code)).toBe(true);

    await expect(svc.completeAccountRecovery({ challengeId, code, newPassword: NEW })).resolves.toEqual({ userId: u });
    const cred = (await h.pg.query(`SELECT password_hash, locked_until FROM user_credentials WHERE user_id = $1`, [u])).rows[0];
    expect(await verify(cred.password_hash, NEW)).toBe(true);
    expect(cred.locked_until).toBeNull();
    expect((await challenge(challengeId)).close_reason).toBe('Consumed');
    expect((await h.pg.query(`SELECT revoke_reason FROM user_sessions WHERE id = $1`, [s.sessionId])).rows[0].revoke_reason).toBe('AccountRecovered');

    const all = JSON.stringify([await h.outbox(), h.direct]);
    for (const secret of [code, NEW, ch.code_hash, cred.password_hash]) expect(all).not.toContain(secret);

    // A used code cannot be replayed.
    await expectUseCaseError(svc.completeAccountRecovery({ challengeId, code, newPassword: 'yet another passphrase' }), 'Forbidden', 'InvalidOrExpiredCode');
  });

  it('answers unknown, Deactivated and no-mobile accounts exactly like a real one, without sending, and audits Denied', async () => {
    const deact = await h.fx.user({ status: 'Deactivated' });
    const noMobile = await h.fx.user();
    const results = [
      await svc.startAccountRecovery({ email: 'nobody@example.org' }),
      await svc.startAccountRecovery({ email: await email(deact) }),
      await svc.startAccountRecovery({ email: await email(noMobile), channel: 'Mobile' }),
    ];
    for (const r of results) expect(r.challengeId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent).toHaveLength(0);
    expect(h.direct.map((r) => r.reason)).toEqual(expect.arrayContaining(['UnknownEmail', 'AccountDeactivated', 'NoMobileNumber']));
    // The fake id behaves like any wrong code.
    await expectUseCaseError(svc.completeAccountRecovery({ challengeId: results[0]!.challengeId, code: '123456', newPassword: NEW }), 'Forbidden', 'InvalidOrExpiredCode');
  });

  it('sends to the mobile number when asked, and supersedes the previous open code', async () => {
    const u = await h.fx.user();
    await h.pg.query(`UPDATE users SET mobile_number = '+639171234567' WHERE id = $1`, [u]);
    const first = await svc.startAccountRecovery({ email: await email(u) });
    const second = await svc.startAccountRecovery({ email: await email(u), channel: 'Mobile' });
    expect(sent.map((m) => [m.channel, m.destination])).toEqual([
      ['Email', await email(u)],
      ['Mobile', '+639171234567'],
    ]);
    expect((await challenge(first.challengeId)).close_reason).toBe('Superseded');
    await expectUseCaseError(svc.completeAccountRecovery({ challengeId: first.challengeId, code: sent[0]!.code, newPassword: NEW }), 'Forbidden', 'InvalidOrExpiredCode');
    await svc.completeAccountRecovery({ challengeId: second.challengeId, code: sent[1]!.code, newPassword: NEW });
  });

  it('counts wrong codes (committed) and closes the challenge after 5', async () => {
    const u = await h.fx.user();
    const { challengeId } = await svc.startAccountRecovery({ email: await email(u) });
    const code = sent[0]!.code;
    for (let i = 1; i <= 5; i++) {
      await expectUseCaseError(svc.completeAccountRecovery({ challengeId, code: wrong(code), newPassword: NEW }), 'Forbidden', 'InvalidOrExpiredCode');
      expect((await challenge(challengeId)).attempts).toBe(i);
    }
    expect((await challenge(challengeId)).close_reason).toBe('Exhausted');
    await expectUseCaseError(svc.completeAccountRecovery({ challengeId, code, newPassword: NEW }), 'Forbidden', 'InvalidOrExpiredCode');
    expect(await verify((await h.pg.query(`SELECT password_hash FROM user_credentials WHERE user_id = $1`, [u])).rows[0].password_hash, PASSWORD)).toBe(true);
  });

  it('refuses an expired code and rate-limits to 3 codes per hour (silently)', async () => {
    const u = await h.fx.user();
    const { challengeId } = await svc.startAccountRecovery({ email: await email(u) });
    await h.pg.query(`UPDATE verification_challenges SET created_at = now() - interval '20 minutes', expires_at = now() - interval '1 minute' WHERE id = $1`, [challengeId]);
    await expectUseCaseError(svc.completeAccountRecovery({ challengeId, code: sent[0]!.code, newPassword: NEW }), 'Forbidden', 'InvalidOrExpiredCode');
    await svc.startAccountRecovery({ email: await email(u) });
    await svc.startAccountRecovery({ email: await email(u) });
    expect(sent).toHaveLength(3);
    await svc.startAccountRecovery({ email: await email(u) });
    expect(sent).toHaveLength(3);
    expect(h.direct.some((r) => r.reason === 'RecoveryRateLimited')).toBe(true);
  });

  it('rejects invalid input and a too-short new password; rolls back if delivery fails', async () => {
    await expectUseCaseError(svc.startAccountRecovery({ email: 'not-an-email' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.completeAccountRecovery({ challengeId: 'x', code: '12', newPassword: 'short' }), 'Invalid', 'InvalidInput');

    const u = await h.fx.user();
    const inner = svc as unknown as { db: ConstructorParameters<typeof RecoveryService>[0]; audit: ConstructorParameters<typeof RecoveryService>[1] };
    const failing = new RecoveryService(inner.db, inner.audit, {
      send: async () => {
        throw new Error('gateway down');
      },
    });
    await expect(failing.startAccountRecovery({ email: await email(u) })).rejects.toThrow('gateway down');
    expect((await h.pg.query(`SELECT count(*)::int AS n FROM verification_challenges WHERE user_id = $1`, [u])).rows[0].n).toBe(0);
    expect(h.direct.some((r) => r.outcome === 'Failure' && r.action === 'StartAccountRecovery')).toBe(true);
  });
});
