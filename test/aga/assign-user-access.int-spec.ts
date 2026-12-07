/** UC-AGA-02 Assign User Access, including the decision-14 Facility Administrator allowlist checks. */
import { AccessAssignmentService } from '../../src/aga/ama/access-assignment.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-AGA-02 Assign User Access (integration)', () => {
  let h: Harness;
  let svc: AccessAssignmentService;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(AccessAssignmentService);
  });
  afterAll(() => h.close());

  const access = async (userId: string, facilityId: string) => {
    const uf = (await h.pg.query(`SELECT id FROM user_facilities WHERE user_id = $1 AND facility_id = $2 AND status = 'Active'`, [userId, facilityId])).rows[0];
    if (!uf) return null;
    const roles = (await h.pg.query(`SELECT role_id FROM access_assignments WHERE user_facility_id = $1 AND revoked_at IS NULL ORDER BY role_id`, [uf.id])).rows.map((r) => r.role_id);
    const overrides = (
      await h.pg.query(`SELECT permission_id, override_type FROM assignment_permission_overrides WHERE user_facility_id = $1 AND revoked_at IS NULL ORDER BY permission_id`, [uf.id])
    ).rows.map((r) => `${r.override_type}:${r.permission_id}`);
    return { roles, overrides };
  };

  /** A facility with a Facility Administrator, an allowlisted role (with an Enabled-module permission) and an allowlisted permission. */
  const facilitySetup = async () => {
    const fa = await h.fx.facilityAdmin();
    const f = fa.facilityId;
    const mod = await h.fx.module();
    await h.fx.moduleStatus(f, mod, 'Enabled');
    const role = await h.fx.role();
    const rolePerm = await h.fx.permission(mod);
    await h.fx.rolePermission(role, rolePerm);
    const perm = await h.fx.permission(mod);
    await h.pg.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, role, fa.userId]);
    await h.pg.query(`INSERT INTO facility_grantable_permissions (facility_id, permission_id, added_by) VALUES ($1, $2, $3)`, [f, perm, fa.userId]);
    return { fa, f, mod, role, perm };
  };

  describe('WAH Central Administrator', () => {
    it('assigns, grants, revokes, removes and ends access at a facility, all audited before/after', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      const u = await h.fx.user();
      const [r1, p1, p2] = [await h.fx.role(), await h.fx.permission(), await h.fx.permission()];

      const res = await svc.assignUserAccess(admin, {
        reason: 'test reason',
        userId: u,
        facilityId: f,
        changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: r1 }, { type: 'GrantPermission', permissionId: p1 }, { type: 'RevokePermission', permissionId: p2, reason: 'not needed' }],
      });
      expect(res).toMatchObject({ userId: u, facilityId: f, fulfilledRequestId: null });
      expect(await access(u, f)).toEqual({ roles: [r1], overrides: expect.arrayContaining([`Grant:${p1}`, `Revoke:${p2}`]) });

      await svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'RemoveRole', roleId: r1 }, { type: 'RemoveOverride', permissionId: p2 }] });
      expect(await access(u, f)).toEqual({ roles: [], overrides: [`Grant:${p1}`] });

      await svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'EndFacilityAssignment' }] });
      expect(await access(u, f)).toBeNull();
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM assignment_permission_overrides o JOIN user_facilities uf ON uf.id = o.user_facility_id WHERE uf.user_id = $1 AND o.revoked_at IS NULL`, [u])).rows[0].n).toBe(0);

      const recs = (await h.outbox()).filter((r) => r.use_case_code === 'UC-AGA-02' && r.target?.id === u);
      expect(recs).toHaveLength(3);
      expect(recs[0]).toMatchObject({ outcome: 'Success', facility_id: f, before: { affiliation: null }, after: { roles: [{ role_id: r1 }] } });
    });

    it('is all-or-nothing: a later failing change undoes the earlier ones', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      const u = await h.fx.user();
      const r = await h.fx.role();
      await expectUseCaseError(
        svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: r }, { type: 'AddRole', roleId: r }] }),
        'Conflict',
        'RoleAlreadyAssigned',
      );
      expect(await access(u, f)).toBeNull();
    });

    it('rejects invalid targets and input', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      const u = await h.fx.user();
      const r = await h.fx.role();
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, changes: [{ type: 'AssignToFacility' }] }), 'Forbidden', 'FacilityRequired');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'AddRole', roleId: r }] }), 'Conflict', 'NotAssignedToFacility');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: await h.fx.user({ status: 'Deactivated' }), facilityId: f, changes: [{ type: 'AssignToFacility' }] }), 'Conflict', 'UserDeactivated');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: await h.fx.facility('Inactive'), changes: [{ type: 'AssignToFacility' }] }), 'Conflict', 'FacilityInactive');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: admin.userId, facilityId: f, changes: [{ type: 'AssignToFacility' }] }), 'Forbidden', 'CannotChangeOwnAccess');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [] }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'GrantAdminScope' }] }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'AddRole', roleId: r, validUntil: '2000-01-01T00:00:00Z' }] }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(svc.assignUserAccess(await h.fx.plainUser(), { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'AssignToFacility' }] }), 'Forbidden', 'WrongActor');
    });
  });

  describe('Facility Administrator (decision 14)', () => {
    it('onboards a user at their own facility with allowlisted access; the facility comes from their scope', async () => {
      const { fa, f, role, perm } = await facilitySetup();
      const u = await h.fx.user();
      const res = await svc.assignUserAccess(fa, { reason: 'test reason', userId: u, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role }, { type: 'GrantPermission', permissionId: perm }] });
      expect(res.facilityId).toBe(f);
      expect(await access(u, f)).toEqual({ roles: [role], overrides: [`Grant:${perm}`] });
    });

    it('rejects every allowlist violation, changes nothing, and audits each as Denied', async () => {
      const { fa, f, mod, role, perm } = await facilitySetup();
      const other = await h.fx.facility();
      const u = await h.fx.user();
      await expectUseCaseError(svc.assignUserAccess(fa, { reason: 'test reason', userId: u, changes: [{ type: 'AssignToFacility' }] }), 'Forbidden', 'AtLeastOneRoleRequired');
      h.direct.length = 0;
      await svc.assignUserAccess(fa, { reason: 'test reason', userId: u, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role }] });

      const adminRole = await h.fx.role();
      await h.pg.query(`UPDATE roles SET role_scope = 'Facility' WHERE id = $1`, [adminRole]);
      await h.pg.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, adminRole, fa.userId]);
      const offRole = await h.fx.role();
      const offPerm = await h.fx.permission(mod);
      const disabledMod = await h.fx.module();
      await h.fx.moduleStatus(f, disabledMod, 'Disabled');
      const roleWithDisabled = await h.fx.role();
      await h.fx.rolePermission(roleWithDisabled, await h.fx.permission(disabledMod));
      await h.pg.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, roleWithDisabled, fa.userId]);
      const permNoModuleRow = await h.fx.permission(await h.fx.module());
      await h.pg.query(`INSERT INTO facility_grantable_permissions (facility_id, permission_id, added_by) VALUES ($1, $2, $3)`, [f, permNoModuleRow, fa.userId]);
      const anotherAdmin = await h.fx.user();
      await h.fx.scope(anotherAdmin, 'Central');

      const cases: [unknown, string][] = [
        [{ userId: u, changes: [{ type: 'AddRole', roleId: offRole }] }, 'RoleNotGrantable'],
        [{ userId: u, changes: [{ type: 'GrantPermission', permissionId: offPerm }] }, 'PermissionNotGrantable'],
        [{ userId: u, facilityId: other, changes: [{ type: 'AddRole', roleId: role }] }, 'WrongFacility'],
        [{ userId: u, changes: [{ type: 'AddRole', roleId: roleWithDisabled }] }, 'ModuleNotEnabled'],
        [{ userId: u, changes: [{ type: 'GrantPermission', permissionId: permNoModuleRow }] }, 'ModuleNotEnabled'],
        [{ userId: fa.userId, changes: [{ type: 'AssignToFacility' }] }, 'CannotChangeOwnAccess'],
        [{ userId: anotherAdmin, changes: [{ type: 'AssignToFacility' }] }, 'TargetIsAdministrator'],
        [{ userId: u, changes: [{ type: 'AddRole', roleId: adminRole }] }, 'AdminRoleNotAssignable'],
        [{ userId: u, changes: [{ type: 'RemoveRole', roleId: role }] }, 'AtLeastOneRoleRequired'],
        [{ userId: u, changes: [{ type: 'EndFacilityAssignment' }] }, 'ChangeNotAllowedForFacilityAdministrator'],
        [{ userId: u, changes: [{ type: 'AddRole', roleId: role }], sourceRequestId: '00000000-0000-7000-8000-000000000000' }, 'FulfilmentIsCentralOnly'],
        // One bad change spoils the batch: the allowlisted role is not added either.
        [{ userId: u, changes: [{ type: 'GrantPermission', permissionId: perm }, { type: 'AddRole', roleId: offRole }] }, 'RoleNotGrantable'],
      ];
      for (const [input, code] of cases) await expectUseCaseError(svc.assignUserAccess(fa, { reason: 'test reason', ...(input as object) }), 'Forbidden', code);

      expect(await access(u, f)).toEqual({ roles: [role], overrides: [] });
      expect(await access(u, other)).toBeNull();
      const denied = h.direct.filter((r) => r.use_case_code === 'UC-AGA-02' && r.outcome === 'Denied' && r.actor.id === fa.userId);
      expect(denied.map((r) => r.reason)).toEqual(cases.map(([, c]) => c));
      expect(denied.every((r) => r.facility_id === f || r.reason === 'WrongFacility')).toBe(true);
    });

    it('removes access at their facility (frontend rule): role removal and Revoke keep at least one role; a Revoke cannot be lifted; reason required', async () => {
      const { fa, f, role, perm } = await facilitySetup();
      const second = await h.fx.role();
      await h.pg.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, second, fa.userId]);
      const u = await h.fx.user();
      await svc.assignUserAccess(fa, { reason: 'joined', userId: u, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role }, { type: 'AddRole', roleId: second }] });

      await expectUseCaseError(svc.assignUserAccess(fa, { userId: u, changes: [{ type: 'RemoveRole', roleId: second }] }), 'Invalid', 'InvalidInput');
      await svc.assignUserAccess(fa, { reason: 'changed duties', userId: u, changes: [{ type: 'RemoveRole', roleId: second }, { type: 'RevokePermission', permissionId: perm, reason: 'not needed' }] });
      expect(await access(u, f)).toEqual({ roles: [role], overrides: [`Revoke:${perm}`] });
      await expectUseCaseError(svc.assignUserAccess(fa, { reason: 'x', userId: u, changes: [{ type: 'RemoveOverride', permissionId: perm }] }), 'Forbidden');
      await expectUseCaseError(svc.assignUserAccess(fa, { reason: 'x', userId: u, changes: [{ type: 'RemoveRole', roleId: role }] }), 'Forbidden', 'AtLeastOneRoleRequired');
      await expectUseCaseError(svc.assignUserAccess(fa, { reason: 'x', userId: u, changes: [{ type: 'EndFacilityAssignment' }] }), 'Forbidden', 'ChangeNotAllowedForFacilityAdministrator');
      expect((await h.outbox()).filter((r) => r.use_case_code === 'UC-AGA-02' && r.target?.id === u).at(-1)).toMatchObject({ after: { reason: 'changed duties' } });
    });

    it('cross-facility: access granted at Facility A gives the Facility Administrator of B nothing to act on, and A cannot act at B', async () => {
      const a = await facilitySetup();
      const b = await facilitySetup();
      const u = await h.fx.user();
      await svc.assignUserAccess(a.fa, { reason: 'test reason', userId: u, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: a.role }] });
      // B's admin cannot add A's role (not on B's allowlist), and the user is not assigned at B.
      await expectUseCaseError(svc.assignUserAccess(b.fa, { reason: 'test reason', userId: u, changes: [{ type: 'AddRole', roleId: a.role }] }), 'Forbidden', 'RoleNotGrantable');
      await expectUseCaseError(svc.assignUserAccess(b.fa, { reason: 'test reason', userId: u, changes: [{ type: 'AddRole', roleId: b.role }] }), 'Conflict', 'NotAssignedToFacility');
      await expectUseCaseError(svc.assignUserAccess(a.fa, { reason: 'test reason', userId: u, facilityId: b.f, changes: [{ type: 'AddRole', roleId: a.role }] }), 'Forbidden', 'WrongFacility');
      expect(await access(u, b.f)).toBeNull();
    });
  });

  describe('fulfilling an approved request (rule 2)', () => {
    const request = async (f: string, opts: { status?: string; type?: 'Onboarding' | 'AccessChange'; items: [string, string | null, string | null, string | null][] }) => {
      const requester = await h.fx.user();
      const reviewer = await h.fx.user();
      const status = opts.status ?? 'Approved';
      const id = (
        await h.pg.query(
          `INSERT INTO access_requests (facility_id, request_type, requested_by, status, reviewed_by, reviewed_at, reviewer_note)
           VALUES ($1, $2, $3, $4::request_status, CASE WHEN $4::request_status <> 'Pending' THEN $5::uuid END, CASE WHEN $4::request_status <> 'Pending' THEN now() END,
                   CASE WHEN $4::request_status IN ('Rejected', 'ModifiedApproved') THEN 'reviewer reason' END) RETURNING id`,
          [f, opts.type ?? 'AccessChange', requester, status, reviewer],
        )
      ).rows[0].id as string;
      for (const [action, target, roleId, permissionId] of opts.items) {
        const create = action === 'CreateUser';
        await h.pg.query(
          `INSERT INTO access_request_items (request_id, action, target_user_id, proposed_email, proposed_display_name, role_id, permission_id)
           VALUES ($1, $2, $3, $4::citext, CASE WHEN $4::citext IS NOT NULL THEN 'New Person' END, $5, $6)`,
          [id, action, create ? null : target, create ? target : null, roleId, permissionId],
        );
      }
      return id;
    };
    const fulfilled = async (id: string) => (await h.pg.query(`SELECT fulfilled_at, fulfilled_by FROM access_requests WHERE id = $1`, [id])).rows[0];

    it('applies exactly the approved items, records fulfilled_at/by and source_request_id, and only once', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      const u = await h.fx.user();
      await h.fx.affiliate(u, f);
      const r = await h.fx.role();
      const id = await request(f, { items: [['AddRole', u, r, null]] });

      const res = await svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: id, changes: [{ type: 'AddRole', roleId: r }] });
      expect(res.fulfilledRequestId).toBe(id);
      expect(await fulfilled(id)).toMatchObject({ fulfilled_by: admin.userId });
      expect((await h.pg.query(`SELECT source_request_id FROM access_assignments WHERE role_id = $1`, [r])).rows[0].source_request_id).toBe(id);
      expect((await h.outbox()).find((x) => x.request_id === id)).toMatchObject({ use_case_code: 'UC-AGA-02', outcome: 'Success' });

      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: id, changes: [{ type: 'RemoveRole', roleId: r }] }), 'Conflict', 'RequestAlreadyFulfilled');
    });

    it('fulfils an onboarding request for the proposed person, with AssignToFacility', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      const email = `new-${Date.now()}@example.org`;
      const u = await h.fx.user({ email });
      const r = await h.fx.role();
      const id = await request(f, { type: 'Onboarding', items: [['CreateUser', email, null, null], ['AddRole', null, r, null]] });
      await svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: id, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: r }] });
      expect(await access(u, f)).toEqual({ roles: [r], overrides: [] });
      expect((await fulfilled(id)).fulfilled_at).not.toBeNull();
      // Someone else's account cannot be used to fulfil it.
      const id2 = await request(f, { type: 'Onboarding', items: [['CreateUser', `x-${email}`, null, null], ['AddRole', null, r, null]] });
      await expectUseCaseError(
        svc.assignUserAccess(admin, { reason: 'test reason', userId: await h.fx.user(), facilityId: f, sourceRequestId: id2, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: r }] }),
        'Forbidden',
        'RequestTargetMismatch',
      );
    });

    it('refuses Pending/Rejected requests, another facility, and changes that differ from the items', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      const u = await h.fx.user();
      await h.fx.affiliate(u, f);
      const [r, r2] = [await h.fx.role(), await h.fx.role()];
      const change = [{ type: 'AddRole', roleId: r }];
      for (const status of ['Pending', 'Rejected']) {
        const id = await request(f, { status, items: [['AddRole', u, r, null]] });
        await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: id, changes: change }), 'Conflict', 'RequestNotApproved');
      }
      const elsewhere = await request(await h.fx.facility(), { items: [['AddRole', u, r, null]] });
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: elsewhere, changes: change }), 'Forbidden', 'RequestForAnotherFacility');
      const id = await request(f, { items: [['AddRole', u, r, null]] });
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: id, changes: [{ type: 'AddRole', roleId: r2 }] }), 'Forbidden', 'RequestItemsMismatch');
      await expectUseCaseError(
        svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, sourceRequestId: id, changes: [...change, { type: 'AddRole', roleId: r2 }] }),
        'Forbidden',
        'RequestItemsMismatch',
      );
      await expectUseCaseError(svc.assignUserAccess(admin, { reason: 'test reason', userId: await h.fx.user(), facilityId: f, sourceRequestId: id, changes: change }), 'Forbidden', 'RequestTargetMismatch');
      expect((await fulfilled(id)).fulfilled_at).toBeNull();
      expect(await access(u, f)).toEqual({ roles: [], overrides: [] });
    });
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const admin = await h.fx.central();
    const f = await h.fx.facility();
    const u = await h.fx.user();
    const r = await h.fx.role();
    await h.pg.query(`ALTER TABLE access_assignments ADD CONSTRAINT tmp_block CHECK (role_id <> '${r}') NOT VALID`);
    try {
      await expect(svc.assignUserAccess(admin, { reason: 'test reason', userId: u, facilityId: f, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: r }] })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE access_assignments DROP CONSTRAINT tmp_block`);
    }
    expect(await access(u, f)).toBeNull();
    expect(h.direct.find((x) => x.use_case_code === 'UC-AGA-02' && x.outcome === 'Failure' && x.target?.id === u)).toBeDefined();
  });
});
