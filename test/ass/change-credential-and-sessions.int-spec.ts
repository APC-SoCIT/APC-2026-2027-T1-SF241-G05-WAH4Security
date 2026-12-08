/** UC-ASS-01 Change Authentication Credential and UC-ASS-04 Terminate Active Session. */
import { verify } from 'argon2';
import { CredentialService } from '../../src/ass/acm/credential.service';
import { SessionAdministrationService } from '../../src/ass/session-administration.service';
import { expectUseCaseError, type Harness, PASSWORD, startHarness } from '../support/use-case-harness';

const NEW = 'a brand new long passphrase';

describe('UC-ASS-01 Change Authentication Credential (integration)', () => {
  let h: Harness;
  let svc: CredentialService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(CredentialService);
  });
  afterAll(() => h.close());

  const cred = async (id: string) =>
    (await h.pg.query(`SELECT password_hash, failed_attempts, locked_until FROM user_credentials WHERE user_id = $1`, [id])).rows[0];
  const sessions = async (id: string) =>
    (await h.pg.query(`SELECT id, revoke_reason FROM user_sessions WHERE user_id = $1 ORDER BY created_at, id`, [id])).rows;

  /** UC-ASS-01 is a portal function, and the portal is for administrators only (owner, 9 Dec 2026). */
  const admin = async (opts: Parameters<Harness['fx']['user']>[0] = {}) => {
    const u = await h.fx.user(opts);
    await h.fx.scope(u, 'Central');
    return u;
  };

  it('refuses a user with no administrative scope (they change it through recovery instead)', async () => {
    await expectUseCaseError(svc.changeAuthenticationCredential(await h.fx.plainUser(), { currentPassword: PASSWORD, newPassword: NEW }), 'Forbidden', 'NoPortalAccess');
  });

  it('changes the password, keeps the current session, ends the others, resets counters, audits without secrets', async () => {
    const u = await admin();
    const other = await h.fx.session(u, { serviceId: await h.fx.service() }); // e.g. a WAH4C session
    const me = await h.fx.session(u);
    await h.pg.query(`UPDATE user_credentials SET failed_attempts = 2 WHERE user_id = $1`, [u]);

    const r = await svc.changeAuthenticationCredential(me, { currentPassword: PASSWORD, newPassword: NEW });
    expect(r.endedSessions).toBe(1);
    const c = await cred(u);
    expect(await verify(c.password_hash, NEW)).toBe(true);
    expect(c.failed_attempts).toBe(0);
    expect(await sessions(u)).toEqual([
      { id: other.sessionId, revoke_reason: 'PasswordChanged' },
      { id: me.sessionId, revoke_reason: null },
    ]);
    const all = JSON.stringify([await h.outbox(), h.direct]);
    expect(all).not.toContain(NEW);
    expect(all).not.toContain(PASSWORD);
    expect(all).not.toContain(c.password_hash);
  });

  it('counts a wrong current password toward the lockout (committed), and refuses while locked', async () => {
    const u = await admin();
    const me = await h.fx.session(u);
    for (let i = 1; i <= 2; i++) {
      await expectUseCaseError(svc.changeAuthenticationCredential(me, { currentPassword: 'nope', newPassword: NEW }), 'Forbidden', 'WrongCurrentPassword');
      expect((await cred(u)).failed_attempts).toBe(i);
    }
    await expectUseCaseError(svc.changeAuthenticationCredential(me, { currentPassword: 'nope', newPassword: NEW }), 'Forbidden', 'WrongCurrentPasswordLockedOut');
    expect((await cred(u)).locked_until).not.toBeNull();
    await expectUseCaseError(svc.changeAuthenticationCredential(me, { currentPassword: PASSWORD, newPassword: NEW }), 'Forbidden', 'AccountLocked');
    expect(await verify((await cred(u)).password_hash, PASSWORD)).toBe(true);
  });

  it('enforces the interim policy: at least 12 characters, and different from the current password', async () => {
    const me = await h.fx.session(await admin());
    await expectUseCaseError(svc.changeAuthenticationCredential(me, { currentPassword: PASSWORD, newPassword: 'short' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.changeAuthenticationCredential(me, { currentPassword: PASSWORD, newPassword: PASSWORD }), 'Invalid', 'NewPasswordSameAsCurrent');
    expect(JSON.stringify(h.direct)).not.toContain('short');
  });

  it('rejects an ended session (Unauthenticated) and a user with no password credential', async () => {
    const u = await admin();
    const me = await h.fx.session(u);
    await h.pg.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'x' WHERE id = $1`, [me.sessionId]);
    await expectUseCaseError(svc.changeAuthenticationCredential(me, { currentPassword: PASSWORD, newPassword: NEW }), 'Unauthenticated');
    const noCred = await h.fx.session(await admin({ password: false }));
    await expectUseCaseError(svc.changeAuthenticationCredential(noCred, { currentPassword: PASSWORD, newPassword: NEW }), 'Forbidden', 'NoPasswordCredential');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const u = await admin();
    await h.fx.session(u, { serviceId: await h.fx.service() });
    const me = await h.fx.session(u);
    await h.pg.query(`ALTER TABLE user_sessions ADD CONSTRAINT tmp_block CHECK (revoke_reason IS DISTINCT FROM 'PasswordChanged') NOT VALID`);
    try {
      await expect(svc.changeAuthenticationCredential(me, { currentPassword: PASSWORD, newPassword: NEW })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE user_sessions DROP CONSTRAINT tmp_block`);
    }
    expect(await verify((await cred(u)).password_hash, PASSWORD)).toBe(true);
    expect(h.direct.find((r) => r.use_case_code === 'UC-ASS-01' && r.outcome === 'Failure' && r.target?.id === u)).toBeDefined();
  });
});

describe('UC-ASS-04 Terminate Active Session (integration)', () => {
  let h: Harness;
  let svc: SessionAdministrationService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(SessionAdministrationService);
  });
  afterAll(() => h.close());

  it('lets a Central Administrator list live sessions and end one', async () => {
    const admin = await h.fx.central();
    const victim = await h.fx.user();
    const s = await h.fx.session(victim);

    const list = await svc.listActiveSessions(admin, { userId: victim });
    expect(list.map((x) => x.id)).toEqual([s.sessionId]);
    expect(Object.keys(list[0]!)).not.toContain('token_hash');

    await expect(svc.terminateActiveSession(admin, { sessionId: s.sessionId, reason: 'suspicious' })).resolves.toEqual({ sessionId: s.sessionId, userId: victim });
    const row = (await h.pg.query(`SELECT revoked_at, revoked_by, revoke_reason FROM user_sessions WHERE id = $1`, [s.sessionId])).rows[0];
    expect(row).toMatchObject({ revoked_by: admin.userId, revoke_reason: 'TerminatedByAdministrator: suspicious' });
    expect(await svc.listActiveSessions(admin, { userId: victim })).toEqual([]);
    expect((await h.outbox()).find((r) => r.action === 'TerminateActiveSession')).toMatchObject({ outcome: 'Success', target: { id: s.sessionId } });
  });

  it('refuses plain users for terminating and listing; a Facility Admin cannot see sessions outside their group', async () => {
    const s = await h.fx.session(await h.fx.user());
    await expectUseCaseError(svc.terminateActiveSession(await h.fx.plainUser(), { sessionId: s.sessionId }), 'Forbidden', 'WrongActor');
    await expectUseCaseError(svc.terminateActiveSession(await h.fx.facilityAdmin(), { sessionId: s.sessionId }), 'NotFound', 'SessionNotFound');
    await expectUseCaseError(svc.listActiveSessions(await h.fx.plainUser()), 'Forbidden', 'WrongActor');
    expect((await h.pg.query(`SELECT revoked_at FROM user_sessions WHERE id = $1`, [s.sessionId])).rows[0].revoked_at).toBeNull();
  });

  it('lets a Facility Admin end sessions of people in their WAH group (frontend Sessions page), not their own or another administrator’s', async () => {
    const f = await h.fx.facility();
    await h.pg.query(`UPDATE facilities SET wah_group = 'WAH4H' WHERE id = $1`, [f]);
    const fa = await h.fx.facilityAdmin(f);
    const u = await h.fx.user();
    await h.fx.affiliate(u, f);
    const s = await h.fx.session(u);
    await expect(svc.terminateActiveSession(fa, { sessionId: s.sessionId })).resolves.toEqual({ sessionId: s.sessionId, userId: u });
    expect((await h.outbox()).filter((r) => r.action === 'TerminateActiveSession').at(-1)).toMatchObject({ facility_id: f, severity: 'high', wah_group: 'WAH4H' });

    await expectUseCaseError(svc.terminateActiveSession(fa, { sessionId: fa.sessionId }), 'Forbidden', 'UseSignOutForOwnSession');
    const other = await h.fx.facilityAdmin(f);
    await h.fx.affiliate(other.userId, f);
    await expectUseCaseError(svc.terminateActiveSession(fa, { sessionId: other.sessionId }), 'Forbidden', 'TargetIsAdministrator');
  });

  it('lets a Facility Admin list (not end) the sessions of people in their own WAH group only', async () => {
    const group = async (g: string | null) => {
      const f = await h.fx.facility();
      await h.pg.query(`UPDATE facilities SET wah_group = $2 WHERE id = $1`, [f, g]);
      return f;
    };
    const [mine, sameGroup, otherGroup] = [await group('WAH4C'), await group('WAH4C'), await group('WAH4H')];
    const fa = await h.fx.facilityAdmin(mine);
    const person = async (f: string) => {
      const u = await h.fx.user();
      await h.fx.affiliate(u, f);
      return (await h.fx.session(u)).sessionId;
    };
    const [a, b, c] = [await person(mine), await person(sameGroup), await person(otherGroup)];
    const seen = (await svc.listActiveSessions(fa)).map((x) => x.id);
    expect(seen).toEqual(expect.arrayContaining([a, b]));
    expect(seen).not.toContain(c);
    const all = (await svc.listActiveSessions(await h.fx.central())).map((x) => x.id);
    expect(all).toEqual(expect.arrayContaining([a, b, c]));
  });

  it('reports unknown and already-ended sessions', async () => {
    const admin = await h.fx.central();
    await expectUseCaseError(svc.terminateActiveSession(admin, { sessionId: '00000000-0000-7000-8000-000000000000' }), 'NotFound', 'SessionNotFound');
    const s = await h.fx.session(await h.fx.user());
    await svc.terminateActiveSession(admin, { sessionId: s.sessionId });
    await expectUseCaseError(svc.terminateActiveSession(admin, { sessionId: s.sessionId }), 'Conflict', 'SessionAlreadyEnded');
    await expectUseCaseError(svc.terminateActiveSession(admin, { sessionId: 'x' }), 'Invalid', 'InvalidInput');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const admin = await h.fx.central();
    const s = await h.fx.session(await h.fx.user());
    await h.pg.query(`ALTER TABLE user_sessions ADD CONSTRAINT tmp_block CHECK (revoke_reason IS NULL OR revoke_reason NOT LIKE 'TerminatedBy%') NOT VALID`);
    try {
      await expect(svc.terminateActiveSession(admin, { sessionId: s.sessionId })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE user_sessions DROP CONSTRAINT tmp_block`);
    }
    expect((await h.pg.query(`SELECT revoked_at FROM user_sessions WHERE id = $1`, [s.sessionId])).rows[0].revoked_at).toBeNull();
    expect(h.direct.find((r) => r.use_case_code === 'UC-ASS-04' && r.outcome === 'Failure' && r.target?.id === s.sessionId)).toBeDefined();
  });
});
