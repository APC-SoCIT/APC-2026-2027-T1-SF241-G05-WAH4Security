/** UC-FMG-01 Onboard Healthcare Facility and UC-FMG-02 Update Facility Information. */
import { FacilityInformationService } from '../../src/fmg/fa/facility-information.service';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { expectUseCaseError, type Harness, startHarness, facilityForm } from '../support/use-case-harness';

describe('UC-FMG-01 / UC-FMG-02 Facility Administration (integration)', () => {
  let h: Harness;
  let onboard: FacilityOnboardingService;
  let update: FacilityInformationService;
  beforeAll(async () => {
    h = await startHarness();
    onboard = h.get(FacilityOnboardingService);
    update = h.get(FacilityInformationService);
  });
  afterAll(() => h.close());

  let n = 0;
  const code = () => `HC-${++n}-${Date.now().toString(36)}`;
  const row = async (id: string) => (await h.pg.query(`SELECT code, name, facility_type, status, created_by, updated_by FROM facilities WHERE id = $1`, [id])).rows[0];

  describe('UC-FMG-01', () => {
    it('onboards an Active facility with no modules and no administrator; audited', async () => {
      const admin = await h.fx.central();
      const c = code();
      const r = await onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: c.toLowerCase(), name: 'Barangay Health Center', facilityType: 'Rural Health Unit' });
      expect(r.code).toBe(c.toUpperCase());
      expect(await row(r.facilityId)).toEqual({ code: c.toUpperCase(), name: 'Barangay Health Center', facility_type: 'Rural Health Unit', status: 'Active', created_by: admin.userId, updated_by: admin.userId });
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM facility_modules WHERE facility_id = $1`, [r.facilityId])).rows[0].n).toBe(0);
      expect((await h.outbox()).find((x) => x.use_case_code === 'UC-FMG-01' && x.target?.id === r.facilityId)).toMatchObject({ outcome: 'Success', facility_id: r.facilityId });
    });

    it('takes the client form: DOH code (unique), WAH group, PhilHealth for YAKAP types, contact and documents checklist', async () => {
      const admin = await h.fx.central();
      const doh = `DOH ${process.pid}-${Date.now()}`;
      const r = await onboard.onboardHealthcareFacility(admin, {
        code: code(), name: 'YAKAP Clinic', facilityType: 'Private YAKAP facility', dohCode: doh, wahGroup: 'WAH4C',
        philhealthAccreditation: 'PH-123', contactEmail: 'Clinic@Example.test', contactPhone: '+63 2 8123 4567', contactPerson: 'Dr. Sample',
        documents: { cipherkey: true, moa: true, moaAnnexes: false, nda: true },
      });
      const f = (await h.pg.query(`SELECT doh_code, wah_group, philhealth_accreditation, contact_email, cipherkey_on_file, moa_on_file, moa_annexes_on_file, nda_on_file FROM facilities WHERE id = $1`, [r.facilityId])).rows[0];
      expect(f).toEqual({ doh_code: doh, wah_group: 'WAH4C', philhealth_accreditation: 'PH-123', contact_email: 'clinic@example.test', cipherkey_on_file: true, moa_on_file: true, moa_annexes_on_file: false, nda_on_file: true });

      // DOH codes compare without case or spaces.
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { code: code(), name: 'X', dohCode: doh.replace(' ', '').toLowerCase(), wahGroup: 'WAH4C' }), 'Conflict', 'DohCodeTaken');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'X', facilityType: 'OPD Hospital with YAKAP' }), 'Invalid', 'PhilhealthAccreditationRequired');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'X', facilityType: 'BHS' }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { code: code(), name: 'X', wahGroup: 'WAH4C' }), 'Invalid');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { code: code(), name: 'X', dohCode: `D-${Date.now()}` }), 'Invalid');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'X', wahGroup: 'WAH4PCE' }), 'Invalid', 'InvalidInput');

      // UC-FMG-02: the DOH code and group cannot be cleared; another facility's DOH code is refused.
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: r.facilityId, dohCode: null }), 'Invalid');
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: r.facilityId, philhealthAccreditation: null }), 'Invalid', 'PhilhealthAccreditationRequired');
      const other = await onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'Other' });
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: other.facilityId, dohCode: doh }), 'Conflict', 'DohCodeTaken');
      await update.updateFacilityInformation(admin, { facilityId: r.facilityId, documents: { moaAnnexes: true }, wahGroup: 'WAH4H' });
      expect((await h.pg.query(`SELECT moa_annexes_on_file, wah_group FROM facilities WHERE id = $1`, [r.facilityId])).rows[0]).toEqual({ moa_annexes_on_file: true, wah_group: 'WAH4H' });
    });

    it('turns on the facility type’s starting modules (frontend TYPE_MODULES), active ones only, in the same change', async () => {
      const admin = await h.fx.central();
      const [itr, abtc, retired] = [await h.fx.module(), await h.fx.module(), await h.fx.module()];
      await h.pg.query(`UPDATE modules SET active = false WHERE id = $1`, [retired]);
      await h.pg.query(
        `INSERT INTO facility_type_modules (facility_type, module_id) VALUES ('Private facility with MCP', $1), ('Private facility with MCP', $3), ('Private facility with ABTC', $2)`,
        [itr, abtc, retired],
      );
      const r = await onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'Maternal Clinic', facilityType: 'Private facility with MCP' });
      expect(r.enabledModuleIds).toEqual([itr]);
      expect((await h.pg.query(`SELECT module_id, status, changed_by FROM facility_modules WHERE facility_id = $1`, [r.facilityId])).rows).toEqual([
        { module_id: itr, status: 'Enabled', changed_by: admin.userId },
      ]);
      expect((await h.outbox()).find((x) => x.use_case_code === 'UC-FMG-01' && x.target?.id === r.facilityId)).toMatchObject({ after: { enabled_module_ids: [itr] } });
      // Head office (no list) and no type: no modules.
      const head = await onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'Head Office', facilityType: 'Client head office' });
      expect(head.enabledModuleIds).toEqual([]);
    });

    it('stores the address hierarchy and coordinates', async () => {
      const admin = await h.fx.central();
      const r = await onboard.onboardHealthcareFacility(admin, { ...facilityForm(),
        code: code(),
        name: 'Sample Health Center',
        address: { addressLine: '1 Sample St.', barangay: 'Poblacion', cityMunicipality: 'Makati', region: 'NCR', postalCode: '1210', latitude: 14.5547, longitude: 121.0244 },
      });
      const a = (await h.pg.query(`SELECT address_line, barangay, city_municipality, province, region, postal_code, latitude::float8 AS lat, longitude::float8 AS lng FROM facilities WHERE id = $1`, [r.facilityId])).rows[0];
      expect(a).toEqual({ address_line: '1 Sample St.', barangay: 'Poblacion', city_municipality: 'Makati', province: null, region: 'NCR', postal_code: '1210', lat: 14.5547, lng: 121.0244 });
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'X', address: { latitude: 14.5 } }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'X', address: { postalCode: '12' } }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'X', address: { street: 'x' } }), 'Invalid', 'InvalidInput');
    });

    it('refuses duplicate codes, bad input, Facility Administrators and plain users', async () => {
      const admin = await h.fx.central();
      const c = code();
      await onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: c, name: 'A' });
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: c.toLowerCase(), name: 'B' }), 'Conflict', 'FacilityCodeTaken');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: 'has space', name: 'B' }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: '' }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'B', status: 'Inactive' }), 'Invalid', 'InvalidInput');
      for (const caller of [await h.fx.facilityAdmin(), await h.fx.plainUser()]) {
        await expectUseCaseError(onboard.onboardHealthcareFacility(caller, { ...facilityForm(), code: code(), name: 'X' }), 'Forbidden', 'WrongActor');
      }
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const admin = await h.fx.central();
      await h.pg.query(`ALTER TABLE facilities ADD CONSTRAINT tmp_block CHECK (name <> 'Blocked') NOT VALID`);
      try {
        await expect(onboard.onboardHealthcareFacility(admin, { ...facilityForm(), code: code(), name: 'Blocked' })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE facilities DROP CONSTRAINT tmp_block`);
      }
      expect(h.direct.find((r) => r.use_case_code === 'UC-FMG-01' && r.outcome === 'Failure')).toBeDefined();
    });
  });

  describe('UC-FMG-02', () => {
    it('updates name, type and status with before/after; the code cannot change', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      await update.updateFacilityInformation(admin, { facilityId: f, name: 'Renamed RHU', facilityType: 'Client head office' });
      await update.updateFacilityInformation(admin, { facilityId: f, status: 'Inactive' });
      expect(await row(f)).toMatchObject({ name: 'Renamed RHU', facility_type: 'Client head office', status: 'Inactive', updated_by: admin.userId });
      const rec = (await h.outbox()).filter((x) => x.use_case_code === 'UC-FMG-02' && x.target?.id === f);
      expect(rec[1]).toMatchObject({ before: { status: 'Active' }, after: { status: 'Inactive' } });
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: f, code: 'NEW-CODE' }), 'Invalid', 'InvalidInput');
    });

    it('updates only the address fields given, and null clears one', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      await update.updateFacilityInformation(admin, { facilityId: f, address: { barangay: 'Kapitolyo', cityMunicipality: 'Pasig', postalCode: '1603' } });
      await update.updateFacilityInformation(admin, { facilityId: f, address: { postalCode: null, latitude: 14.5764, longitude: 121.0851 } });
      const a = (await h.pg.query(`SELECT barangay, city_municipality, postal_code, latitude::float8 AS lat FROM facilities WHERE id = $1`, [f])).rows[0];
      expect(a).toEqual({ barangay: 'Kapitolyo', city_municipality: 'Pasig', postal_code: null, lat: 14.5764 });
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: f, address: { latitude: 14.5764, longitude: 121.0851 } }), 'Conflict', 'NothingChanged');
    });

    it('deactivating a facility makes its Facility Administrator scope unusable', async () => {
      const admin = await h.fx.central();
      const fa = await h.fx.facilityAdmin();
      await update.updateFacilityInformation(admin, { facilityId: fa.facilityId, status: 'Inactive' });
      await expectUseCaseError(onboard.onboardHealthcareFacility(fa, { ...facilityForm(), code: code(), name: 'X' }), 'Forbidden', 'WrongActor');
    });

    it('refuses unknown facilities, no-op updates, empty updates and the wrong actors', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: '00000000-0000-7000-8000-000000000000', name: 'X' }), 'NotFound', 'FacilityNotFound');
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: f, status: 'Active' }), 'Conflict', 'NothingChanged');
      await expectUseCaseError(update.updateFacilityInformation(admin, { facilityId: f }), 'Invalid', 'NothingToChange');
      const fa = await h.fx.facilityAdmin(f);
      await expectUseCaseError(update.updateFacilityInformation(fa, { facilityId: f, name: 'Mine now' }), 'Forbidden', 'WrongActor');
      expect(h.direct.find((r) => r.use_case_code === 'UC-FMG-02' && r.reason === 'WrongActor')).toMatchObject({ facility_id: f });
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const admin = await h.fx.central();
      const f = await h.fx.facility();
      await h.pg.query(`ALTER TABLE facilities ADD CONSTRAINT tmp_block CHECK (name <> 'Blocked') NOT VALID`);
      try {
        await expect(update.updateFacilityInformation(admin, { facilityId: f, name: 'Blocked' })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE facilities DROP CONSTRAINT tmp_block`);
      }
      expect((await row(f)).name).toBe('Facility');
      expect(h.direct.find((r) => r.use_case_code === 'UC-FMG-02' && r.outcome === 'Failure' && r.target?.id === f)).toBeDefined();
    });
  });
});
