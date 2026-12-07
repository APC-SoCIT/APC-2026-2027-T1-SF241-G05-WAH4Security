/** The Users page list: filters, paging, and Facility Admin group-wide visibility. */
import { UserDirectoryService } from '../../src/ial/user-directory.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('User directory (integration)', () => {
  let h: Harness;
  let svc: UserDirectoryService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(UserDirectoryService);
  });
  afterAll(() => h.close());

  const group = (f: string, g: 'WAH4C' | 'WAH4H' | null) => h.pg.query(`UPDATE facilities SET wah_group = $2 WHERE id = $1`, [f, g]);
  const tag = () => `dir${process.pid}${Date.now()}`;

  it('a Facility Admin sees people at facilities of their own WAH group, and only those facilities’ access', async () => {
    const fa = await h.fx.facilityAdmin();
    const [sameGroup, otherGroup] = [await h.fx.facility(), await h.fx.facility()];
    await group(fa.facilityId, 'WAH4H');
    await group(sameGroup, 'WAH4H');
    await group(otherGroup, 'WAH4C');
    const t = tag();
    const [a, b, c] = [await h.fx.user({ email: `${t}a@example.org` }), await h.fx.user({ email: `${t}b@example.org` }), await h.fx.user({ email: `${t}c@example.org` })];
    await h.fx.affiliate(a, fa.facilityId);
    await h.fx.affiliate(b, sameGroup);
    await h.fx.affiliate(b, otherGroup);
    await h.fx.affiliate(c, otherGroup);

    const r = await svc.listUsers(fa, { search: t });
    expect(r.users.map((u) => u.id).sort()).toEqual([a, b].sort());
    expect(r.users.find((u) => u.id === b)!.facilities.map((f) => f.facilityId)).toEqual([sameGroup]);
    await expectUseCaseError(svc.listUsers(fa, { facilityId: otherGroup }), 'Forbidden', 'FacilityNotVisible');
    expect((await svc.listUsers(fa, { facilityId: sameGroup, search: t })).users.map((u) => u.id)).toEqual([b]);

    // With no group, only their own facility.
    await group(fa.facilityId, null);
    expect((await svc.listUsers(fa, { search: t })).users.map((u) => u.id)).toEqual([a]);
  });

  it('a Super Admin sees everyone, filtered by status, facility and role, with paging and the activation result', async () => {
    const central = await h.fx.central();
    const t = tag();
    const f = await h.fx.facility();
    const role = await h.fx.role();
    const ids: string[] = [];
    for (const status of ['Active', 'Inactive', 'Deactivated'] as const) ids.push(await h.fx.user({ status, email: `${t}${status}@example.org` }));
    const pending = (
      await h.pg.query(`INSERT INTO users (email, display_name, status) VALUES ($1, 'Pending P', 'PendingActivation') RETURNING id`, [`${t}pending@example.org`])
    ).rows[0].id;
    await h.pg.query(`INSERT INTO account_activation_links (user_id, token_hash, sent_to, email_result, expires_at) VALUES ($1, $2, $3, 'Failed', now() + interval '1 day')`, [
      pending,
      `hash-${t}`,
      `${t}pending@example.org`,
    ]);
    const uf = await h.fx.affiliate(ids[0]!, f);
    await h.pg.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf, role, central.userId]);

    expect((await svc.listUsers(central, { search: t })).total).toBe(4);
    expect((await svc.listUsers(central, { search: t, status: 'PendingActivation' })).users).toMatchObject([{ id: pending, activationEmail: 'Failed' }]);
    expect((await svc.listUsers(central, { search: t, status: 'Deactivated' })).users.map((u) => u.id)).toEqual([ids[2]]);
    expect((await svc.listUsers(central, { roleId: role })).users).toMatchObject([{ id: ids[0], facilities: [{ facilityId: f, roleIds: [role] }] }]);
    expect((await svc.listUsers(central, { facilityId: f })).users.map((u) => u.id)).toEqual([ids[0]]);
    const page = await svc.listUsers(central, { search: t, limit: 2, offset: 2 });
    expect(page).toMatchObject({ total: 4, limit: 2, offset: 2 });
    expect(page.users).toHaveLength(2);
  });

  it('refuses plain users and bad filters', async () => {
    await expectUseCaseError(svc.listUsers(await h.fx.plainUser(), {}), 'Forbidden', 'WrongActor');
    await expectUseCaseError(svc.listUsers(await h.fx.central(), { status: 'Locked' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.listUsers(await h.fx.central(), { limit: 0 }), 'Invalid', 'InvalidInput');
  });
});
