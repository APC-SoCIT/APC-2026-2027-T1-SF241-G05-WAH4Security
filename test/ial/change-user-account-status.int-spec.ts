/** UC-IAL-02 Change User Account Status, and its automated 51-day inactivity path (C9). */
import { AccountStatusService } from '../../src/ial/account-status.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-IAL-02 Change User Account Status (integration)', () => {
  let h: Harness;
  let svc: AccountStatusService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(AccountStatusService);
  });
  afterAll(() => h.close());

  const status = async (id: string) =>
    (await h.pg.query(`SELECT status, status_changed_by, deactivated_at, deactivated_by FROM users WHERE id = $1`, [id])).rows[0];
  const liveSessions = async (id: string) =>
    Number((await h.pg.query(`SELECT count(*) FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL`, [id])).rows[0].count);

  it('deactivates an account and ends all its sessions in the same transaction, audited with before/after', async () => {
    const admin = await h.fx.central();
    const target = await h.fx.user();
    await h.fx.session(target);
    await h.fx.session(target, { serviceId: await h.fx.service() });

    await expect(svc.changeUserAccountStatus(admin, { userId: target, status: 'Deactivated', reason: 'left WAH' })).resolves.toEqual({
      userId: target,
      status: 'Deactivated',
    });
    expect(await status(target)).toMatchObject({ status: 'Deactivated', status_changed_by: admin.userId, deactivated_by: admin.userId });
    expect(await liveSessions(target)).toBe(0);
    const rec = (await h.outbox()).find((r) => r.target?.id === target)!;
    expect(rec).toMatchObject({ use_case_code: 'UC-IAL-02', outcome: 'Success', actor: { type: 'User', id: admin.userId }, before: { status: 'Active' } });
    expect((rec.after as { ended_session_ids: string[] }).ended_session_ids).toHaveLength(2);
  });

  it('reactivates a Deactivated account and clears the deactivation fields', async () => {
    const admin = await h.fx.central();
    const target = await h.fx.user({ status: 'Deactivated' });
    await svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: target, status: 'Active' });
    expect(await status(target)).toMatchObject({ status: 'Active', deactivated_at: null, deactivated_by: null });
  });

  it('rejects the wrong actor: plain user and app sessions; a Facility Administrator only for non-admins at their facility', async () => {
    const target = await h.fx.user();
    const fa = await h.fx.facilityAdmin();
    await expectUseCaseError(svc.changeUserAccountStatus(fa, { reason: 'test reason', userId: target, status: 'Inactive' }), 'Forbidden', 'UserNotAtYourFacility');
    await expectUseCaseError(svc.changeUserAccountStatus(await h.fx.plainUser(), { reason: 'test reason', userId: target, status: 'Inactive' }), 'Forbidden', 'WrongActor');
    const c = await h.fx.user();
    await h.fx.scope(c, 'Central');
    const appSession = await h.fx.session(c, { serviceId: await h.fx.service() });
    await expectUseCaseError(svc.changeUserAccountStatus(appSession, { reason: 'test reason', userId: target, status: 'Inactive' }), 'Forbidden', 'AppSessionNotAllowed');
    expect((await status(target)).status).toBe('Active');
    expect(h.direct.filter((r) => r.target?.id === target).map((r) => [r.outcome, r.reason])).toEqual([
      ['Denied', 'UserNotAtYourFacility'],
      ['Denied', 'WrongActor'],
      ['Denied', 'AppSessionNotAllowed'],
    ]);
  });

  it('lets a Facility Administrator change the status of a person at their facility (not another administrator); audited with the facility', async () => {
    const fa = await h.fx.facilityAdmin();
    const target = await h.fx.user();
    await h.fx.affiliate(target, fa.facilityId);
    await svc.changeUserAccountStatus(fa, { reason: 'left the facility', userId: target, status: 'Deactivated' });
    expect((await status(target)).status).toBe('Deactivated');
    expect((await h.outbox()).find((x) => x.use_case_code === 'UC-IAL-02' && x.target?.id === target)).toMatchObject({ facility_id: fa.facilityId, outcome: 'Success' });

    const otherAdmin = await h.fx.facilityAdmin(fa.facilityId);
    await expectUseCaseError(svc.changeUserAccountStatus(fa, { reason: 'x', userId: otherAdmin.userId, status: 'Inactive' }), 'Forbidden');
    await expectUseCaseError(svc.changeUserAccountStatus(fa, { userId: target, status: 'Active' }), 'Invalid', 'InvalidInput');
  });

  it('Pending Activation: can only be Deactivated; reactivating an account that never set a password returns it to Pending Activation', async () => {
    const admin = await h.fx.central();
    const pending = (await h.pg.query(`INSERT INTO users (email, display_name, status) VALUES ($1, 'P', 'PendingActivation') RETURNING id`, [`pend-${Date.now()}@example.org`])).rows[0].id;
    for (const s of ['Active', 'Inactive']) {
      await expectUseCaseError(svc.changeUserAccountStatus(admin, { reason: 'x', userId: pending, status: s }), 'Conflict', 'AccountPendingActivation');
    }
    await svc.changeUserAccountStatus(admin, { reason: 'never joined', userId: pending, status: 'Deactivated' });
    expect((await status(pending)).status).toBe('Deactivated');
    await svc.changeUserAccountStatus(admin, { reason: 'joining after all', userId: pending, status: 'Active' });
    expect((await status(pending)).status).toBe('PendingActivation');
  });

  it('rejects an ended session', async () => {
    const admin = await h.fx.central();
    await h.pg.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'x' WHERE id = $1`, [admin.sessionId]);
    await expectUseCaseError(svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: await h.fx.user(), status: 'Inactive' }), 'Unauthenticated');
  });

  it('rejects invalid input, unknown users, no-op changes and self-changes', async () => {
    const admin = await h.fx.central();
    await expectUseCaseError(svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: 'nope', status: 'Frozen' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: (await h.fx.user()), status: 'Active', extra: 1 }), 'Invalid');
    await expectUseCaseError(
      svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: '00000000-0000-7000-8000-000000000000', status: 'Inactive' }),
      'NotFound',
      'UserNotFound',
    );
    await expectUseCaseError(svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: await h.fx.user(), status: 'Active' }), 'Conflict', 'StatusUnchanged');
    await expectUseCaseError(svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: admin.userId, status: 'Inactive' }), 'Forbidden', 'CannotChangeOwnStatus');
    const invalidRec = h.direct.find((r) => r.reason === 'InvalidInput')!;
    expect(JSON.stringify(invalidRec)).not.toContain('Frozen');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const admin = await h.fx.central();
    const target = await h.fx.user();
    await h.fx.session(target);
    await h.pg.query(`ALTER TABLE user_sessions ADD CONSTRAINT tmp_block_revoke CHECK (revoke_reason IS DISTINCT FROM 'AccountDeactivated') NOT VALID`);
    try {
      await expect(svc.changeUserAccountStatus(admin, { reason: 'test reason', userId: target, status: 'Deactivated' })).rejects.toThrow(/tmp_block_revoke/);
    } finally {
      await h.pg.query(`ALTER TABLE user_sessions DROP CONSTRAINT tmp_block_revoke`);
    }
    expect((await status(target)).status).toBe('Active');
    expect(await liveSessions(target)).toBe(1);
    expect(h.direct.find((r) => r.target?.id === target && r.outcome === 'Failure')).toBeDefined();
  });

  describe('51-day inactivity job (System actor)', () => {
    it('marks Active accounts Inactive after 51 days without login (or since creation), and only those', async () => {
      const old = await h.fx.user();
      const neverLoggedOld = await h.fx.user();
      const recent = await h.fx.user();
      const exactly50 = await h.fx.user();
      const alreadyInactive = await h.fx.user({ status: 'Inactive' });
      const deactivated = await h.fx.user({ status: 'Deactivated' });
      await h.pg.query(`UPDATE users SET last_login_at = now() - interval '52 days' WHERE id = $1`, [old]);
      await h.pg.query(`UPDATE users SET created_at = now() - interval '60 days' WHERE id = $1`, [neverLoggedOld]);
      await h.pg.query(`UPDATE users SET last_login_at = now() - interval '2 days', created_at = now() - interval '90 days' WHERE id = $1`, [recent]);
      await h.pg.query(`UPDATE users SET last_login_at = now() - interval '50 days' WHERE id = $1`, [exactly50]);
      await h.pg.query(`UPDATE users SET created_at = now() - interval '90 days' WHERE id = ANY($1)`, [[alreadyInactive, deactivated]]);

      const { markedInactive } = await svc.applyInactivityRule();
      expect(markedInactive.sort()).toEqual([old, neverLoggedOld].sort());
      expect(await status(old)).toMatchObject({ status: 'Inactive', status_changed_by: null });
      expect((await status(recent)).status).toBe('Active');
      expect((await status(exactly50)).status).toBe('Active');
      expect((await status(deactivated)).status).toBe('Deactivated');

      const recs = (await h.outbox()).filter((r) => r.target?.id === old);
      expect(recs).toEqual([expect.objectContaining({ actor: { type: 'System', id: null }, reason: 'NoLoginFor51Days', after: { status: 'Inactive' } })]);

      // Idempotent.
      expect((await svc.applyInactivityRule()).markedInactive).toEqual([]);
    });
  });
});
