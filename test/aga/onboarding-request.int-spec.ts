/** UC-AGA-03 Request Facility User Onboarding. */
import { OnboardingRequestService } from '../../src/aga/arg/onboarding-request.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-AGA-03 Request Facility User Onboarding (integration)', () => {
  let h: Harness;
  let svc: OnboardingRequestService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(OnboardingRequestService);
  });
  afterAll(() => h.close());

  const count = async (sql: string, p: unknown[] = []) => (await h.pg.query(sql, p)).rows[0].n as number;

  it('records a Pending request for the Facility Administrator’s own facility, and creates no account or access', async () => {
    const fa = await h.fx.facilityAdmin();
    const [r, p] = [await h.fx.role(), await h.fx.permission()];
    const users = await count(`SELECT count(*)::int AS n FROM users`);
    const { requestId } = await svc.requestFacilityUserOnboarding(fa, { email: 'New.Nurse@Example.org', displayName: 'New Nurse', roleIds: [r, r], permissionIds: [p], reason: 'new hire' });

    const req = (await h.pg.query(`SELECT facility_id, request_type, requested_by, status, reason FROM access_requests WHERE id = $1`, [requestId])).rows[0];
    expect(req).toEqual({ facility_id: fa.facilityId, request_type: 'Onboarding', requested_by: fa.userId, status: 'Pending', reason: 'new hire' });
    const items = (await h.pg.query(`SELECT action, proposed_email, role_id, permission_id FROM access_request_items WHERE request_id = $1 ORDER BY action::text`, [requestId])).rows;
    expect(items).toEqual([
      { action: 'AddRole', proposed_email: null, role_id: r, permission_id: null },
      { action: 'CreateUser', proposed_email: 'new.nurse@example.org', role_id: null, permission_id: null },
      { action: 'GrantPermission', proposed_email: null, role_id: null, permission_id: p },
    ]);
    expect(await count(`SELECT count(*)::int AS n FROM users`)).toBe(users);
    expect(await count(`SELECT count(*)::int AS n FROM user_facilities WHERE facility_id = $1`, [fa.facilityId])).toBe(0);
    expect((await h.outbox()).find((x) => x.request_id === requestId)).toMatchObject({ use_case_code: 'UC-AGA-03', outcome: 'Success', facility_id: fa.facilityId });
  });

  it('may ask for roles outside the allowlist (that is what requests are for), but not inactive or unknown ones', async () => {
    const fa = await h.fx.facilityAdmin();
    await svc.requestFacilityUserOnboarding(fa, { email: 'a@example.org', displayName: 'A', roleIds: [await h.fx.role()] });
    const inactive = await h.fx.role();
    await h.pg.query(`UPDATE roles SET active = false WHERE id = $1`, [inactive]);
    await expectUseCaseError(svc.requestFacilityUserOnboarding(fa, { email: 'b@example.org', displayName: 'B', roleIds: [inactive] }), 'Conflict', 'RoleInactive');
    await expectUseCaseError(
      svc.requestFacilityUserOnboarding(fa, { email: 'b@example.org', displayName: 'B', permissionIds: ['00000000-0000-7000-8000-000000000000'] }),
      'NotFound',
      'PermissionNotFound',
    );
  });

  it('refuses a second Pending request for the same email at the facility, but not at another facility', async () => {
    const fa = await h.fx.facilityAdmin();
    await svc.requestFacilityUserOnboarding(fa, { email: 'dup@example.org', displayName: 'Dup' });
    await expectUseCaseError(svc.requestFacilityUserOnboarding(fa, { email: 'DUP@example.org', displayName: 'Dup' }), 'Conflict', 'DuplicatePendingRequest');
    await svc.requestFacilityUserOnboarding(await h.fx.facilityAdmin(), { email: 'dup@example.org', displayName: 'Dup' });
  });

  it('does not reveal whether the person already has an account', async () => {
    const fa = await h.fx.facilityAdmin();
    const existing = (await h.pg.query(`SELECT email FROM users WHERE id = $1`, [await h.fx.user()])).rows[0].email;
    await expect(svc.requestFacilityUserOnboarding(fa, { email: existing, displayName: 'Existing' })).resolves.toEqual({ requestId: expect.any(String) });
  });

  it('refuses Central Administrators, plain users, app sessions, a facility field in the input, and invalid input', async () => {
    for (const caller of [await h.fx.central(), await h.fx.plainUser()]) {
      await expectUseCaseError(svc.requestFacilityUserOnboarding(caller, { email: 'c@example.org', displayName: 'C' }), 'Forbidden', 'WrongActor');
    }
    const fa = await h.fx.facilityAdmin();
    await expectUseCaseError(svc.requestFacilityUserOnboarding(fa, { email: 'c@example.org', displayName: 'C', facilityId: await h.fx.facility() }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.requestFacilityUserOnboarding(fa, { email: 'nope', displayName: 'C' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.requestFacilityUserOnboarding(fa, { email: 'c@example.org' }), 'Invalid', 'InvalidInput');
    const app = await h.fx.session(fa.userId, { serviceId: await h.fx.service() });
    await expectUseCaseError(svc.requestFacilityUserOnboarding(app, { email: 'c@example.org', displayName: 'C' }), 'Forbidden', 'AppSessionNotAllowed');
    expect(h.direct.filter((r) => r.use_case_code === 'UC-AGA-03' && r.outcome === 'Denied').length).toBeGreaterThanOrEqual(6);
  });

  it('refuses a Facility Administrator whose facility is Inactive', async () => {
    const f = await h.fx.facility();
    const fa = await h.fx.facilityAdmin(f);
    await h.pg.query(`UPDATE facilities SET status = 'Inactive' WHERE id = $1`, [f]);
    // The scope of an Inactive facility is not usable, so the caller is not a Facility Administrator.
    await expectUseCaseError(svc.requestFacilityUserOnboarding(fa, { email: 'd@example.org', displayName: 'D' }), 'Forbidden', 'WrongActor');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const fa = await h.fx.facilityAdmin();
    await h.pg.query(`ALTER TABLE access_request_items ADD CONSTRAINT tmp_block CHECK (proposed_email IS DISTINCT FROM 'blocked@example.org') NOT VALID`);
    try {
      await expect(svc.requestFacilityUserOnboarding(fa, { email: 'blocked@example.org', displayName: 'B' })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE access_request_items DROP CONSTRAINT tmp_block`);
    }
    expect(await count(`SELECT count(*)::int AS n FROM access_requests WHERE facility_id = $1`, [fa.facilityId])).toBe(0);
    expect(h.direct.find((r) => r.use_case_code === 'UC-AGA-03' && r.outcome === 'Failure')).toBeDefined();
  });
});
