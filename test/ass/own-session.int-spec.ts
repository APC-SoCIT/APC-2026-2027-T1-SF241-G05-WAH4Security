/** Who-am-I and sign-out (UC-ASS-03 session lifecycle; frontend team's request). */
import { OwnSessionService } from '../../src/ass/acm/own-session.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('Own session: who-am-I and sign-out (integration)', () => {
  let h: Harness;
  let svc: OwnSessionService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(OwnSessionService);
  });
  afterAll(() => h.close());

  const code = async (table: 'roles' | 'permissions', id: string) => (await h.pg.query(`SELECT code FROM ${table} WHERE id = $1`, [id])).rows[0].code as string;

  it('an administrator sees their own roles and effective permissions per facility (roles + Grant - Revoke, module Enabled)', async () => {
    const u = await h.fx.user();
    const [f, other] = [await h.fx.facility(), await h.fx.facility()];
    const [on, off] = [await h.fx.module(), await h.fx.module()];
    await h.fx.moduleStatus(f, on, 'Enabled');
    await h.fx.moduleStatus(f, off, 'Disabled');
    const role = await h.fx.role();
    const [pRole, pRevoked, pOff, pGrant] = [await h.fx.permission(on), await h.fx.permission(on), await h.fx.permission(off), await h.fx.permission(on)];
    for (const p of [pRole, pRevoked, pOff]) await h.fx.rolePermission(role, p);
    const uf = await h.fx.affiliate(u, f);
    const by = (await h.fx.central()).userId;
    await h.pg.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf, role, by]);
    await h.pg.query(
      `INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, reason, granted_by) VALUES ($1, $2, 'Revoke', 'x', $4), ($1, $3, 'Grant', NULL, $4)`,
      [uf, pRevoked, pGrant, by],
    );
    await h.fx.affiliate(u, other);
    await h.fx.scope(u, 'Facility', f);

    const me = await svc.whoAmI(await h.fx.session(u));
    expect(me).toMatchObject({ userId: u, status: 'Active', role: 'Facility Admin', adminFacilityId: f });
    const here = me.facilities.find((x) => x.facilityId === f)!;
    expect(here.roles.map((r) => r.id)).toEqual([role]);
    expect([...here.permissions].sort()).toEqual([await code('permissions', pRole), await code('permissions', pGrant)].sort());
    // No cross-facility leakage: nothing at the other facility.
    expect(me.facilities.find((x) => x.facilityId === other)).toMatchObject({ roles: [], permissions: [] });
  });

  it('names the portal role: Super Admin, Facility Admin', async () => {
    expect((await svc.whoAmI(await h.fx.central())).role).toBe('Super Admin');
    const fa = await h.fx.facilityAdmin();
    expect(await svc.whoAmI(fa)).toMatchObject({ role: 'Facility Admin', adminFacilityId: fa.facilityId });
  });

  it('the portal is for administrators only (owner, 9 Dec 2026): a plain user or an app session is refused; losing admin status ends it at once', async () => {
    const plain = await h.fx.user();
    await expectUseCaseError(svc.whoAmI(await h.fx.session(plain)), 'Forbidden', 'NoPortalAccess');
    const admin = await h.fx.user();
    const scope = await h.fx.scope(admin, 'Central');
    await expectUseCaseError(svc.whoAmI(await h.fx.session(admin, { serviceId: await h.fx.service() })), 'Forbidden', 'AppSessionNotAllowed');
    const portal = await h.fx.session(admin);
    await expect(svc.whoAmI(portal)).resolves.toMatchObject({ role: 'Super Admin' });
    await h.pg.query(`UPDATE administrative_assignments SET revoked_at = now() WHERE id = $1`, [scope]);
    await expectUseCaseError(svc.whoAmI(portal), 'Forbidden', 'NoPortalAccess');
    // Sign-out still works for any session, so the portal can clear it.
    await expect(svc.signOut(portal)).resolves.toEqual({ sessionId: portal.sessionId });
  });

  it('sign-out ends only the caller’s session; afterwards the session is refused', async () => {
    const u = await h.fx.user();
    await h.fx.scope(u, 'Central');
    const [s1, s2] = [await h.fx.session(u), await h.fx.session(u, { serviceId: await h.fx.service() })];
    await expect(svc.signOut(s1)).resolves.toEqual({ sessionId: s1.sessionId });
    const rows = (await h.pg.query(`SELECT id, revoke_reason FROM user_sessions WHERE user_id = $1 ORDER BY id`, [u])).rows;
    expect(rows).toEqual(expect.arrayContaining([{ id: s1.sessionId, revoke_reason: 'SignedOut' }, { id: s2.sessionId, revoke_reason: null }]));
    await expectUseCaseError(svc.whoAmI(s1), 'Unauthenticated');
    await expectUseCaseError(svc.signOut(s1), 'Unauthenticated');
    await expect(svc.signOut(s2)).resolves.toEqual({ sessionId: s2.sessionId }); // an app session may sign out too
    expect((await h.outbox()).find((r) => r.action === 'SignOut' && r.target?.id === s1.sessionId)).toMatchObject({ use_case_code: 'UC-ASS-03', outcome: 'Success' });
  });

  it('an Inactive account may still sign in and use its session (frontend rule)', async () => {
    const u = await h.fx.user({ status: 'Inactive' });
    await h.fx.scope(u, 'Central');
    await expect(svc.whoAmI(await h.fx.session(u))).resolves.toMatchObject({ status: 'Inactive' });
  });
});
