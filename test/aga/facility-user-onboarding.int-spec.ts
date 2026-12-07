/** UC-AGA-09 Onboard Facility User and UC-AGA-08 Batch Onboard Facility Users (frontend rules). */
import { FacilityUserOnboardingService } from '../../src/aga/ama/facility-user-onboarding.service';
import { ACTIVATION_DELIVERY, type ActivationMessage } from '../../src/ial/activation-delivery';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-AGA-08 / UC-AGA-09 Facility user onboarding (integration)', () => {
  let h: Harness;
  let svc: FacilityUserOnboardingService;
  const links: ActivationMessage[] = [];
  let failFor: string | null = null;
  beforeAll(async () => {
    h = await startHarness([
      {
        provide: ACTIVATION_DELIVERY,
        useValue: {
          send: async (m: ActivationMessage) => {
            if (m.to === failFor) throw new Error('bounced');
            links.push(m);
          },
        },
      },
    ]);
    svc = h.get(FacilityUserOnboardingService);
  });
  afterAll(() => h.close());

  let n = 0;
  const email = () => `onb${++n}-${Date.now()}@example.test`;
  const person = (over: Record<string, unknown> = {}) => ({
    lastName: 'Reyes',
    firstName: 'Ana',
    middleName: 'Lopez',
    sex: 'Female',
    birthday: '1992-05-17',
    email: email(),
    phone: '09171234567',
    designation: 'Nurse',
    employer: 'Sample Employer',
    ...over,
  });
  const roleCode = async (id: string) => (await h.pg.query(`SELECT code FROM roles WHERE id = $1`, [id])).rows[0].code as string;
  const accessAt = async (userId: string, facilityId: string) =>
    (
      await h.pg.query(
        `SELECT a.role_id FROM user_facilities uf JOIN access_assignments a ON a.user_facility_id = uf.id AND a.revoked_at IS NULL
          WHERE uf.user_id = $1 AND uf.facility_id = $2 AND uf.status = 'Active'`,
        [userId, facilityId],
      )
    ).rows.map((r) => r.role_id);

  const setup = async () => {
    const fa = await h.fx.facilityAdmin();
    const f = fa.facilityId;
    const mod = await h.fx.module();
    await h.fx.moduleStatus(f, mod, 'Enabled');
    const role = await h.fx.role();
    await h.fx.rolePermission(role, await h.fx.permission(mod));
    await h.pg.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, role, fa.userId]);
    return { fa, f, mod, role };
  };

  describe('UC-AGA-09 (one person)', () => {
    it('a new email: Pending Activation account, DPS/TAC, access with the role, activation link; audited', async () => {
      const { fa, f, role } = await setup();
      const p = person();
      const r = await svc.onboardFacilityUser(fa, { ...p, roleId: role, dps: true, tac: true });
      expect(r).toEqual({ userId: expect.any(String), facilityId: f, outcome: 'Created', activationEmail: 'Sent' });
      const u = (await h.pg.query(`SELECT status, display_name, created_by FROM users WHERE id = $1`, [r.userId])).rows[0];
      expect(u).toEqual({ status: 'PendingActivation', display_name: 'Ana Lopez Reyes', created_by: fa.userId });
      expect(await accessAt(r.userId, f)).toEqual([role]);
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM policy_acceptances WHERE user_id = $1`, [r.userId])).rows[0].n).toBe(2);
      expect(links.some((l) => l.to === p.email)).toBe(true);
      expect((await h.outbox()).find((x) => x.use_case_code === 'UC-AGA-09' && x.target?.id === r.userId)).toMatchObject({
        outcome: 'Success',
        facility_id: f,
        after: { outcome: 'Created', role_id: role, status: 'PendingActivation' },
      });
    });

    it('an existing account (AF-01) is reused, gets access here, and no new link; one already here is refused (EF-03)', async () => {
      const { fa, f, role } = await setup();
      const e = email();
      const existing = await h.fx.user({ email: e });
      const before = links.length;
      const r = await svc.onboardFacilityUser(fa, { ...person({ email: e.toUpperCase() }), roleId: role, dps: true, tac: true });
      expect(r).toMatchObject({ userId: existing, outcome: 'Reused', activationEmail: null });
      expect(links.length).toBe(before);
      expect(await accessAt(existing, f)).toEqual([role]);
      await expectUseCaseError(svc.onboardFacilityUser(fa, { ...person({ email: e }), roleId: role, dps: true, tac: true }), 'Conflict', 'AlreadyHasAccessAtFacility');
    });

    it('a failed email leaves the account Pending with the link marked Failed', async () => {
      const { fa, role } = await setup();
      const p = person();
      failFor = p.email;
      try {
        const r = await svc.onboardFacilityUser(fa, { ...p, roleId: role, dps: true, tac: true });
        expect(r.activationEmail).toBe('Failed');
        expect((await h.pg.query(`SELECT email_result FROM account_activation_links WHERE user_id = $1`, [r.userId])).rows[0].email_result).toBe('Failed');
      } finally {
        failFor = null;
      }
    });

    it('refuses: not allowlisted, admin role, another facility, self, Deactivated, an administrator, missing DPS/TAC, plain users; nothing written', async () => {
      const { fa, f, role } = await setup();
      const offRole = await h.fx.role();
      const adminRole = await h.fx.role();
      await h.pg.query(`UPDATE roles SET role_scope = 'Facility' WHERE id = $1`, [adminRole]);
      await h.pg.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, adminRole, fa.userId]);
      const selfEmail = (await h.pg.query(`SELECT email FROM users WHERE id = $1`, [fa.userId])).rows[0].email;
      const deactivated = email();
      await h.fx.user({ email: deactivated, status: 'Deactivated' });
      const adminEmail = email();
      await h.fx.scope(await h.fx.user({ email: adminEmail }), 'Central');
      const ok = { roleId: role, dps: true, tac: true };

      const cases: [unknown, string, string][] = [
        [{ ...person(), ...ok, roleId: offRole }, 'Forbidden', 'RoleNotGrantable'],
        [{ ...person(), ...ok, roleId: adminRole }, 'Forbidden', 'AdminRoleNotAssignable'],
        [{ ...person(), ...ok, facilityId: await h.fx.facility() }, 'Forbidden', 'WrongFacility'],
        [{ ...person({ email: selfEmail }), ...ok }, 'Forbidden', 'CannotChangeOwnAccess'],
        [{ ...person({ email: deactivated }), ...ok }, 'Conflict', 'UserDeactivated'],
        [{ ...person({ email: adminEmail }), ...ok }, 'Forbidden', 'TargetIsAdministrator'],
        [{ ...person(), ...ok, dps: false }, 'Invalid', 'InvalidInput'],
        [{ ...person({ middleName: '' }), ...ok }, 'Invalid', 'InvalidInput'],
      ];
      for (const [input, kind, code] of cases) await expectUseCaseError(svc.onboardFacilityUser(fa, input), kind, code);
      await expectUseCaseError(svc.onboardFacilityUser(await h.fx.plainUser(), { ...person(), ...ok }), 'Forbidden', 'WrongActor');
      // A Super Admin must name the facility.
      await expectUseCaseError(svc.onboardFacilityUser(await h.fx.central(), { ...person(), ...ok }), 'Forbidden', 'FacilityRequired');
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM user_facilities WHERE facility_id = $1`, [f])).rows[0].n).toBe(0);
      expect(h.direct.filter((x) => x.use_case_code === 'UC-AGA-09' && x.outcome === 'Denied').length).toBeGreaterThanOrEqual(cases.length);
    });

    it('a Super Admin can onboard at any facility with any active non-admin role', async () => {
      const central = await h.fx.central();
      const f = await h.fx.facility();
      const role = await h.fx.role();
      const r = await svc.onboardFacilityUser(central, { ...person(), facilityId: f, roleId: role, dps: true, tac: true });
      expect(await accessAt(r.userId, f)).toEqual([role]);
    });
  });

  describe('UC-AGA-08 (batch)', () => {
    it('validateOnly reports New / Reuse per row and changes nothing', async () => {
      const { fa, f, role } = await setup();
      const code = await roleCode(role);
      const existingEmail = email();
      await h.fx.user({ email: existingEmail });
      const res = await svc.batchOnboardFacilityUsers(fa, {
        rows: [{ ...person(), role: code.toUpperCase() }, { ...person({ email: existingEmail }), role: code }],
        policiesAccepted: true,
        validateOnly: true,
      });
      expect(res).toEqual({
        valid: true,
        rows: [
          { line: 2, match: 'New', issues: [] },
          { line: 3, match: 'Reuse', issues: [] },
        ],
      });
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM user_facilities WHERE facility_id = $1`, [f])).rows[0].n).toBe(0);
    });

    it('onboards everyone in one go and sends links last', async () => {
      const { fa, f, role } = await setup();
      const code = await roleCode(role);
      const existing = email();
      const existingId = await h.fx.user({ email: existing });
      const rows = [{ ...person(), role: code }, { ...person(), role: code }, { ...person({ email: existing }), role: code }];
      const res = await svc.batchOnboardFacilityUsers(fa, { rows, policiesAccepted: true });
      expect(res).toMatchObject({ facilityId: f, created: 2, reused: 1, failedActivationEmails: 0 });
      expect(await accessAt(existingId, f)).toEqual([role]);
      for (const r of rows.slice(0, 2)) expect(links.some((l) => l.to === r.email)).toBe(true);
      expect((await h.outbox()).find((x) => x.use_case_code === 'UC-AGA-08' && x.target?.id === f)).toMatchObject({ outcome: 'Success', after: { rows: 3, created: 2, reused: 1 } });
    });

    it('one bad row refuses the whole file (all or nothing), listing each issue by line without values', async () => {
      const { fa, f, role } = await setup();
      const code = await roleCode(role);
      const dup = email();
      const already = email();
      const alreadyId = await h.fx.user({ email: already });
      await h.fx.affiliate(alreadyId, f);
      const before = links.length;
      const rows = [
        { ...person(), role: code },
        { ...person({ email: dup }), role: code },
        { ...person({ email: dup }), role: code },
        { ...person(), role: 'NO-SUCH-ROLE' },
        { ...person({ birthday: '1990-13-01' }), role: code },
        { ...person({ email: already }), role: code },
        'not a row',
      ];
      const err = await svc.batchOnboardFacilityUsers(fa, { rows, policiesAccepted: true }).catch((e) => e);
      expect(err).toMatchObject({ name: 'UseCaseError', kind: 'Invalid', code: 'BatchInvalid' });
      expect(err.fields).toEqual([
        'rows.4.email:DuplicateInFile(line 3)',
        'rows.5.role:NotGrantableHere',
        'rows.6.birthday:Invalid',
        'rows.7.email:AlreadyHasAccessAtFacility',
        'rows.8.row:NotAnObject',
      ]);
      expect(JSON.stringify(err.fields)).not.toContain(dup);
      expect(links.length).toBe(before);
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM user_facilities WHERE facility_id = $1`, [f])).rows[0].n).toBe(1);
      expect(h.direct.find((x) => x.use_case_code === 'UC-AGA-08' && x.reason === 'BatchInvalid')).toBeDefined();
    });

    it('refuses an empty or oversized file, missing DPS/TAC, and another facility', async () => {
      const { fa, role } = await setup();
      const code = await roleCode(role);
      await expectUseCaseError(svc.batchOnboardFacilityUsers(fa, { rows: [], policiesAccepted: true }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(svc.batchOnboardFacilityUsers(fa, { rows: Array(501).fill({}), policiesAccepted: true }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(svc.batchOnboardFacilityUsers(fa, { rows: [{ ...person(), role: code }] }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(
        svc.batchOnboardFacilityUsers(fa, { facilityId: await h.fx.facility(), rows: [{ ...person(), role: code }], policiesAccepted: true }),
        'Forbidden',
        'WrongFacility',
      );
    });
  });
});
