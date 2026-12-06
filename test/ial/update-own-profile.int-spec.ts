/** UC-IAL-03 Update Own Profile (through a participating app). */
import { ProfileService } from '../../src/ial/profile.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-IAL-03 Update Own Profile (integration)', () => {
  let h: Harness;
  let svc: ProfileService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(ProfileService);
  });
  afterAll(() => h.close());

  const appCaller = async () => {
    const serviceId = await h.fx.service();
    const userId = await h.fx.user();
    const s = await h.fx.session(userId, { serviceId });
    return { serviceId, userId, sessionId: s.sessionId };
  };
  const profile = async (u: string) => (await h.pg.query(`SELECT * FROM user_professional_profiles WHERE user_id = $1`, [u])).rows[0];

  it('creates then updates the permitted fields, recording the app and before/after', async () => {
    const c = await appCaller();
    await expect(svc.updateOwnProfile(c, { profession: 'Nurse', contactNumber: '+639171234567' })).resolves.toEqual({
      profession: 'Nurse',
      specialty: null,
      contactNumber: '+639171234567',
      licenseNumber: null,
    });
    await svc.updateOwnProfile(c, { specialty: 'Pediatrics', contactNumber: null });
    expect(await profile(c.userId)).toMatchObject({ profession: 'Nurse', specialty: 'Pediatrics', contact_number: null, updated_via_service_id: c.serviceId });
    const recs = (await h.outbox()).filter((r) => r.use_case_code === 'UC-IAL-03');
    expect(recs).toHaveLength(2);
    expect(recs[1]).toMatchObject({ outcome: 'Success', before: { specialty: null }, after: { specialty: 'Pediatrics' } });
  });

  it('rejects every non-self-service field, changing nothing, and audits Denied', async () => {
    const c = await appCaller();
    for (const bad of [{ status: 'Active' }, { password: 'x' }, { roles: [] }, { licenseNumber: 'PRC-1' }, { email: 'a@b.c' }, { profession: 'Doctor', facilityId: 'x' }]) {
      await expectUseCaseError(svc.updateOwnProfile(c, bad), 'Invalid', 'FieldNotSelfEditable');
    }
    expect(await profile(c.userId)).toBeUndefined();
    expect(h.direct.filter((r) => r.reason === 'FieldNotSelfEditable').length).toBeGreaterThanOrEqual(6);
  });

  it('rejects invalid values and an empty update', async () => {
    const c = await appCaller();
    await expectUseCaseError(svc.updateOwnProfile(c, { contactNumber: 'call me' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.updateOwnProfile(c, {}), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.updateOwnProfile(c, 'nope'), 'Invalid', 'InvalidInput');
  });

  it('requires a live session that belongs to the calling app', async () => {
    const c = await appCaller();
    const otherApp = await h.fx.service();
    await expectUseCaseError(svc.updateOwnProfile({ ...c, serviceId: otherApp }, { profession: 'X' }), 'Forbidden', 'SessionNotFromThisService');
    const portal = await h.fx.session(await h.fx.user());
    await expectUseCaseError(svc.updateOwnProfile({ ...portal, serviceId: c.serviceId }, { profession: 'X' }), 'Forbidden', 'SessionNotFromThisService');
    await h.pg.query(`UPDATE participating_services SET active = false WHERE id = $1`, [otherApp]);
    await expectUseCaseError(svc.updateOwnProfile({ ...c, serviceId: otherApp }, { profession: 'X' }), 'Unauthenticated', 'UnknownOrInactiveService');
    await h.pg.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'x' WHERE id = $1`, [c.sessionId]);
    await expectUseCaseError(svc.updateOwnProfile(c, { profession: 'X' }), 'Unauthenticated', 'InvalidOrExpiredSession');
    await expectUseCaseError(svc.updateOwnProfile({ ...c, sessionId: 'x' }, { profession: 'X' }), 'Unauthenticated');
  });

  it('refuses a Deactivated user', async () => {
    const c = await appCaller();
    await h.pg.query(`UPDATE users SET status = 'Deactivated', deactivated_at = now() WHERE id = $1`, [c.userId]);
    await expectUseCaseError(svc.updateOwnProfile(c, { profession: 'X' }), 'Unauthenticated');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const c = await appCaller();
    await h.pg.query(`ALTER TABLE user_professional_profiles ADD CONSTRAINT tmp_block CHECK (profession IS DISTINCT FROM 'Blocked') NOT VALID`);
    try {
      await expect(svc.updateOwnProfile(c, { profession: 'Blocked' })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE user_professional_profiles DROP CONSTRAINT tmp_block`);
    }
    expect(await profile(c.userId)).toBeUndefined();
    expect(h.direct.find((r) => r.use_case_code === 'UC-IAL-03' && r.outcome === 'Failure')).toBeDefined();
  });
});
