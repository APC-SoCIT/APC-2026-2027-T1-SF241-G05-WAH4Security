/** UC-AGA-01 Configure Roles and Permissions (incl. the decision-14 grantable allowlist). */
import { AccessModelService } from '../../src/aga/ama/access-model.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-AGA-01 Configure Roles and Permissions (integration)', () => {
  let h: Harness;
  let svc: AccessModelService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(AccessModelService);
  });
  afterAll(() => h.close());

  it('creates and updates roles and permissions, maps them, and audits before/after', async () => {
    const admin = await h.fx.central();
    const mod = await h.fx.module();
    const role = await svc.configureRolesAndPermissions(admin, { type: 'CreateRole', code: 'wah4c.nurse', name: 'Nurse' });
    const perm = await svc.configureRolesAndPermissions(admin, { type: 'CreatePermission', code: 'wah4c.chart.read', name: 'Read chart', action: 'read', moduleId: mod });
    await svc.configureRolesAndPermissions(admin, { type: 'AddRolePermission', roleId: role.id, permissionId: perm.id });
    await svc.configureRolesAndPermissions(admin, { type: 'UpdateRole', roleId: role.id, name: 'Staff Nurse', description: 'Ward nurse' });
    await svc.configureRolesAndPermissions(admin, { type: 'UpdatePermission', permissionId: perm.id, name: 'Read patient chart' });

    expect((await h.pg.query(`SELECT name, description, updated_by FROM roles WHERE id = $1`, [role.id])).rows[0]).toEqual({
      name: 'Staff Nurse',
      description: 'Ward nurse',
      updated_by: admin.userId,
    });
    expect((await h.pg.query(`SELECT module_id FROM permissions WHERE id = $1`, [perm.id])).rows[0].module_id).toBe(mod);
    expect((await h.pg.query(`SELECT count(*)::int AS n FROM role_permissions WHERE role_id = $1`, [role.id])).rows[0].n).toBe(1);

    const upd = (await h.outbox()).find((r) => r.action === 'ConfigureRolesAndPermissions.UpdateRole');
    expect(upd).toMatchObject({ use_case_code: 'UC-AGA-01', outcome: 'Success', before: { name: 'Nurse' }, after: { name: 'Staff Nurse' } });

    await svc.configureRolesAndPermissions(admin, { type: 'RemoveRolePermission', roleId: role.id, permissionId: perm.id });
    expect((await h.pg.query(`SELECT count(*)::int AS n FROM role_permissions WHERE role_id = $1`, [role.id])).rows[0].n).toBe(0);
  });

  it('maintains the per-facility grantable allowlist', async () => {
    const admin = await h.fx.central();
    const f = await h.fx.facility();
    const role = await h.fx.role();
    const perm = await h.fx.permission();
    await svc.configureRolesAndPermissions(admin, { type: 'AddGrantableRole', facilityId: f, roleId: role });
    await svc.configureRolesAndPermissions(admin, { type: 'AddGrantablePermission', facilityId: f, permissionId: perm });
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'AddGrantableRole', facilityId: f, roleId: role }), 'Conflict', 'AlreadyGrantable');
    expect((await h.pg.query(`SELECT added_by FROM facility_grantable_roles WHERE facility_id = $1`, [f])).rows).toEqual([{ added_by: admin.userId }]);
    expect((await h.outbox()).find((r) => r.action === 'ConfigureRolesAndPermissions.AddGrantableRole')).toMatchObject({ facility_id: f });

    await svc.configureRolesAndPermissions(admin, { type: 'RemoveGrantablePermission', facilityId: f, permissionId: perm });
    await svc.configureRolesAndPermissions(admin, { type: 'RemoveGrantableRole', facilityId: f, roleId: role });
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'RemoveGrantableRole', facilityId: f, roleId: role }), 'NotFound', 'NotGrantable');
  });

  it('refuses Facility Administrators (rule 8), plain users and app sessions; nothing changes', async () => {
    const fa = await h.fx.facilityAdmin();
    const role = await h.fx.role();
    for (const caller of [fa, await h.fx.plainUser()]) {
      await expectUseCaseError(svc.configureRolesAndPermissions(caller, { type: 'CreateRole', code: 'sneaky.role', name: 'X' }), 'Forbidden', 'WrongActor');
      await expectUseCaseError(svc.configureRolesAndPermissions(caller, { type: 'AddGrantableRole', facilityId: fa.facilityId, roleId: role }), 'Forbidden', 'WrongActor');
    }
    const u = await h.fx.user();
    await h.fx.scope(u, 'Central');
    const app = await h.fx.session(u, { serviceId: await h.fx.service() });
    await expectUseCaseError(svc.configureRolesAndPermissions(app, { type: 'CreateRole', code: 'sneaky.role', name: 'X' }), 'Forbidden', 'AppSessionNotAllowed');
    expect((await h.pg.query(`SELECT count(*)::int AS n FROM roles WHERE code = 'sneaky.role'`)).rows[0].n).toBe(0);
    expect((await h.pg.query(`SELECT count(*)::int AS n FROM facility_grantable_roles WHERE facility_id = $1`, [fa.facilityId])).rows[0].n).toBe(0);
    expect(h.direct.filter((r) => r.use_case_code === 'UC-AGA-01' && r.outcome === 'Denied').length).toBeGreaterThanOrEqual(5);
  });

  it('rejects duplicates, unknown and inactive references, and invalid input', async () => {
    const admin = await h.fx.central();
    await svc.configureRolesAndPermissions(admin, { type: 'CreateRole', code: 'dup.role', name: 'A' });
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'CreateRole', code: 'dup.role', name: 'B' }), 'Conflict', 'RoleCodeTaken');

    const inactiveModule = await h.fx.module();
    await h.pg.query(`UPDATE modules SET active = false WHERE id = $1`, [inactiveModule]);
    await expectUseCaseError(
      svc.configureRolesAndPermissions(admin, { type: 'CreatePermission', code: 'p.x', name: 'X', action: 'read', moduleId: inactiveModule }),
      'Conflict',
      'ModuleInactive',
    );
    const role = await h.fx.role();
    const perm = await h.fx.permission();
    await svc.configureRolesAndPermissions(admin, { type: 'UpdatePermission', permissionId: perm, active: false });
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'AddRolePermission', roleId: role, permissionId: perm }), 'Conflict', 'PermissionInactive');
    await expectUseCaseError(
      svc.configureRolesAndPermissions(admin, { type: 'AddGrantableRole', facilityId: '00000000-0000-7000-8000-000000000000', roleId: role }),
      'NotFound',
      'FacilityNotFound',
    );
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'UpdateRole', roleId: role }), 'Invalid', 'NothingToChange');
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'CreateRole', code: 'Bad Code', name: 'X' }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'DeleteRole', roleId: role }), 'Invalid', 'InvalidInput');
    await expectUseCaseError(svc.configureRolesAndPermissions(admin, { type: 'UpdateRole', roleId: role, code: 'renamed' }), 'Invalid', 'InvalidInput');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const admin = await h.fx.central();
    await h.pg.query(`ALTER TABLE roles ADD CONSTRAINT tmp_block CHECK (code <> 'blocked.role') NOT VALID`);
    try {
      await expect(svc.configureRolesAndPermissions(admin, { type: 'CreateRole', code: 'blocked.role', name: 'X' })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE roles DROP CONSTRAINT tmp_block`);
    }
    expect((await h.pg.query(`SELECT count(*)::int AS n FROM roles WHERE code = 'blocked.role'`)).rows[0].n).toBe(0);
    expect(h.direct.find((r) => r.use_case_code === 'UC-AGA-01' && r.outcome === 'Failure')).toBeDefined();
  });
});
