/** UC-FMG-03 Configure, UC-FMG-04 Request and UC-FMG-05 Review facility module changes. */
import { ModuleAvailabilityService } from '../../src/fmg/mag/module-availability.service';
import { ModuleChangeRequestService } from '../../src/fmg/mag/module-change-request.service';
import { ModuleChangeReviewService } from '../../src/fmg/mag/module-change-review.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('Module Availability Governance (integration)', () => {
  let h: Harness;
  let configure: ModuleAvailabilityService;
  let request: ModuleChangeRequestService;
  let review: ModuleChangeReviewService;
  beforeAll(async () => {
    h = await startHarness();
    configure = h.get(ModuleAvailabilityService);
    request = h.get(ModuleChangeRequestService);
    review = h.get(ModuleChangeReviewService);
  });
  afterAll(() => h.close());

  const status = async (f: string, m: string) =>
    (await h.pg.query(`SELECT status FROM facility_modules WHERE facility_id = $1 AND module_id = $2`, [f, m])).rows[0]?.status ?? null;
  const history = async (f: string, m: string) =>
    (await h.pg.query(`SELECT old_status, new_status, changed_by, source_request_id FROM facility_module_history WHERE facility_id = $1 AND module_id = $2 ORDER BY id`, [f, m])).rows;
  const req = async (id: string) => (await h.pg.query(`SELECT status, approved_status, reviewed_by, fulfilled_at, fulfilled_by FROM module_change_requests WHERE id = $1`, [id])).rows[0];

  describe('UC-FMG-03 Configure Facility Module Availability', () => {
    it('enables, disables and removes a module, with trigger-kept history and audit', async () => {
      const admin = await h.fx.central();
      const [f, m] = [await h.fx.facility(), await h.fx.module()];
      await configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: m, status: 'Enabled' });
      await configure.configureFacilityModuleAvailability(admin, { reason: 'test reason', facilityId: f, moduleId: m, status: 'Disabled' });
      await configure.configureFacilityModuleAvailability(admin, { reason: 'test reason', facilityId: f, moduleId: m, status: 'Removed' });
      expect(await status(f, m)).toBe('Removed');
      expect((await history(f, m)).map((r) => [r.old_status, r.new_status, r.changed_by])).toEqual([
        [null, 'Enabled', admin.userId],
        ['Enabled', 'Disabled', admin.userId],
        ['Disabled', 'Removed', admin.userId],
      ]);
      const recs = (await h.outbox()).filter((r) => r.use_case_code === 'UC-FMG-03' && r.facility_id === f);
      expect(recs[1]).toMatchObject({ before: { status: 'Enabled' }, after: { status: 'Disabled' } });
    });

    it('for all facilities: Enabled at every Active facility not yet Enabled; turning off needs a reason and hits every facility', async () => {
      const admin = await h.fx.central();
      const m = await h.fx.module();
      const [f1, f2, off] = [await h.fx.facility(), await h.fx.facility(), await h.fx.facility('Inactive')];
      await configure.configureFacilityModuleAvailability(admin, { facilityId: f1, moduleId: m, status: 'Enabled' });
      const on = await configure.configureFacilityModuleAvailability(admin, { allFacilities: true, moduleId: m, status: 'Enabled' });
      expect(on).toMatchObject({ facilityId: null, status: 'Enabled' });
      expect(on.changedFacilityIds).toContain(f2);
      expect(on.changedFacilityIds).not.toContain(f1);
      expect(on.changedFacilityIds).not.toContain(off);
      expect([await status(f1, m), await status(f2, m), await status(off, m)]).toEqual(['Enabled', 'Enabled', null]);
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { allFacilities: true, moduleId: m, status: 'Enabled' }), 'Conflict', 'StatusUnchanged');

      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { allFacilities: true, moduleId: m, status: 'Disabled' }), 'Invalid', 'InvalidInput');
      const offAll = await configure.configureFacilityModuleAvailability(admin, { allFacilities: true, moduleId: m, status: 'Disabled', reason: 'vendor outage' });
      expect(offAll.changedFacilityIds).toEqual(expect.arrayContaining([f1, f2]));
      expect([await status(f1, m), await status(f2, m)]).toEqual(['Disabled', 'Disabled']);
      expect((await h.outbox()).filter((r) => r.use_case_code === 'UC-FMG-03' && r.target?.id === m).at(-1)).toMatchObject({
        facility_id: null,
        after: { all_facilities: true, reason: 'vendor outage' },
      });

      // Exactly one of facilityId / allFacilities; a request is for one facility only.
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: f1, allFacilities: true, moduleId: m, status: 'Enabled' }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { moduleId: m, status: 'Enabled' }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(
        configure.configureFacilityModuleAvailability(admin, { allFacilities: true, moduleId: m, status: 'Enabled', sourceRequestId: '00000000-0000-7000-8000-000000000000' }),
        'Invalid',
        'InvalidInput',
      );
    });

    it('retries setup: a ConfigFailed module can be Enabled again (audited as a retry); ConfigFailed cannot be set by an admin', async () => {
      const admin = await h.fx.central();
      const [f, m] = [await h.fx.facility(), await h.fx.module()];
      await h.pg.query(`INSERT INTO facility_modules (facility_id, module_id, status) VALUES ($1, $2, 'ConfigFailed')`, [f, m]);
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: m, status: 'ConfigFailed', reason: 'x' }), 'Invalid', 'InvalidInput');
      await configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: m, status: 'Enabled' });
      expect(await status(f, m)).toBe('Enabled');
      expect((await h.outbox()).filter((r) => r.use_case_code === 'UC-FMG-03' && r.facility_id === f).at(-1)).toMatchObject({
        before: { status: 'ConfigFailed' },
        after: { status: 'Enabled', retried_setup_at: [f] },
      });
    });

    it('refuses no-op changes, inactive modules/facilities, unknown ids and the wrong actors', async () => {
      const admin = await h.fx.central();
      const [f, m] = [await h.fx.facility(), await h.fx.module()];
      await configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: m, status: 'Enabled' });
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: m, status: 'Enabled' }), 'Conflict', 'StatusUnchanged');
      const inactiveMod = await h.fx.module();
      await h.pg.query(`UPDATE modules SET active = false WHERE id = $1`, [inactiveMod]);
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: inactiveMod, status: 'Enabled' }), 'Conflict', 'ModuleInactive');
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: await h.fx.facility('Inactive'), moduleId: m, status: 'Enabled' }), 'Conflict', 'FacilityInactive');
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: '00000000-0000-7000-8000-000000000000', status: 'Enabled' }), 'NotFound', 'ModuleNotFound');
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { reason: 'test reason', facilityId: f, moduleId: m, status: 'On' }), 'Invalid', 'InvalidInput');
      const fa = await h.fx.facilityAdmin(f);
      await expectUseCaseError(configure.configureFacilityModuleAvailability(fa, { reason: 'test reason', facilityId: f, moduleId: m, status: 'Disabled' }), 'Forbidden', 'WrongActor');
      expect(await status(f, m)).toBe('Enabled');
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const admin = await h.fx.central();
      const [f, m] = [await h.fx.facility(), await h.fx.module()];
      await h.pg.query(`ALTER TABLE facility_module_history ADD CONSTRAINT tmp_block CHECK (module_id <> '${m}') NOT VALID`);
      try {
        await expect(configure.configureFacilityModuleAvailability(admin, { facilityId: f, moduleId: m, status: 'Enabled' })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE facility_module_history DROP CONSTRAINT tmp_block`);
      }
      expect(await status(f, m)).toBeNull();
      expect(h.direct.find((r) => r.use_case_code === 'UC-FMG-03' && r.outcome === 'Failure')).toBeDefined();
    });
  });

  describe('UC-FMG-04 Request Facility Module Change', () => {
    it('records a Pending request for the Facility Administrator’s own facility and changes nothing', async () => {
      const fa = await h.fx.facilityAdmin();
      const m = await h.fx.module();
      const { requestId } = await request.requestFacilityModuleChange(fa, { moduleId: m, requestedStatus: 'Enabled', reason: 'new clinic service' });
      expect((await h.pg.query(`SELECT facility_id, requested_status, requested_by, status FROM module_change_requests WHERE id = $1`, [requestId])).rows[0]).toEqual({
        facility_id: fa.facilityId,
        requested_status: 'Enabled',
        requested_by: fa.userId,
        status: 'Pending',
      });
      expect(await status(fa.facilityId, m)).toBeNull();
      expect((await h.outbox()).find((r) => r.request_id === requestId)).toMatchObject({ use_case_code: 'UC-FMG-04', facility_id: fa.facilityId });
    });

    it('refuses duplicates, no-op requests, a facility field in the input, and the wrong actors', async () => {
      const fa = await h.fx.facilityAdmin();
      const m = await h.fx.module();
      await request.requestFacilityModuleChange(fa, { reason: 'test reason', moduleId: m, requestedStatus: 'Enabled' });
      await expectUseCaseError(request.requestFacilityModuleChange(fa, { reason: 'test reason', moduleId: m, requestedStatus: 'Enabled' }), 'Conflict', 'DuplicatePendingRequest');
      await expectUseCaseError(request.requestFacilityModuleChange(fa, { reason: 'test reason', moduleId: await h.fx.module(), requestedStatus: 'Disabled' }), 'Conflict', 'AlreadyInRequestedStatus');
      const enabled = await h.fx.module();
      await h.fx.moduleStatus(fa.facilityId, enabled, 'Enabled');
      await expectUseCaseError(request.requestFacilityModuleChange(fa, { reason: 'test reason', moduleId: enabled, requestedStatus: 'Enabled' }), 'Conflict', 'AlreadyInRequestedStatus');
      await expectUseCaseError(request.requestFacilityModuleChange(fa, { reason: 'test reason', moduleId: m, requestedStatus: 'Disabled', facilityId: await h.fx.facility() }), 'Invalid', 'InvalidInput');
      for (const caller of [await h.fx.central(), await h.fx.plainUser()]) {
        await expectUseCaseError(request.requestFacilityModuleChange(caller, { reason: 'test reason', moduleId: m, requestedStatus: 'Enabled' }), 'Forbidden', 'WrongActor');
      }
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const fa = await h.fx.facilityAdmin();
      await h.pg.query(`ALTER TABLE module_change_requests ADD CONSTRAINT tmp_block CHECK (reason IS DISTINCT FROM 'blocked') NOT VALID`);
      try {
        await expect(request.requestFacilityModuleChange(fa, { moduleId: await h.fx.module(), requestedStatus: 'Enabled', reason: 'blocked' })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE module_change_requests DROP CONSTRAINT tmp_block`);
      }
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM module_change_requests WHERE facility_id = $1`, [fa.facilityId])).rows[0].n).toBe(0);
      expect(h.direct.find((r) => r.use_case_code === 'UC-FMG-04' && r.outcome === 'Failure')).toBeDefined();
    });
  });

  describe('UC-FMG-04 cancel and reasons (frontend rules)', () => {
    it('needs a reason; only the requester can cancel, only while Pending; a cancelled request cannot be reviewed', async () => {
      const fa = await h.fx.facilityAdmin();
      const m = await h.fx.module();
      await expectUseCaseError(request.requestFacilityModuleChange(fa, { moduleId: m, requestedStatus: 'Enabled' }), 'Invalid', 'InvalidInput');
      const { requestId } = await request.requestFacilityModuleChange(fa, { reason: 'need it', moduleId: m, requestedStatus: 'Enabled' });

      const otherFa = await h.fx.facilityAdmin(fa.facilityId);
      await expectUseCaseError(request.cancelFacilityModuleChangeRequest(otherFa, { requestId }), 'NotFound', 'RequestNotFound');
      await expectUseCaseError(request.cancelFacilityModuleChangeRequest(await h.fx.central(), { requestId }), 'Forbidden', 'WrongActor');
      await expect(request.cancelFacilityModuleChangeRequest(fa, { requestId })).resolves.toEqual({ requestId, status: 'Cancelled' });
      const row = (await h.pg.query(`SELECT status, cancelled_by, cancelled_at IS NOT NULL AS c FROM module_change_requests WHERE id = $1`, [requestId])).rows[0];
      expect(row).toEqual({ status: 'Cancelled', cancelled_by: fa.userId, c: true });
      await expectUseCaseError(request.cancelFacilityModuleChangeRequest(fa, { requestId }), 'Conflict', 'RequestNoLongerPending');
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(await h.fx.central(), { requestId, decision: 'Approved' }), 'Conflict');
      // A new request may follow a cancelled one.
      await request.requestFacilityModuleChange(fa, { reason: 'need it after all', moduleId: m, requestedStatus: 'Enabled' });
      expect((await h.outbox()).find((r) => r.request_id === requestId && r.action === 'CancelFacilityModuleChangeRequest')).toMatchObject({ use_case_code: 'UC-FMG-04', after: { status: 'Cancelled' } });
    });

    it('a reviewed request cannot be cancelled; Rejected needs a reviewer reason', async () => {
      const fa = await h.fx.facilityAdmin();
      const { requestId } = await request.requestFacilityModuleChange(fa, { reason: 'r', moduleId: await h.fx.module(), requestedStatus: 'Enabled' });
      const admin = await h.fx.central();
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(admin, { requestId, decision: 'Rejected' }), 'Invalid', 'ReasonRequired');
      await review.reviewFacilityModuleChangeRequest(admin, { requestId, decision: 'Rejected', note: 'not licensed yet' });
      await expectUseCaseError(request.cancelFacilityModuleChangeRequest(fa, { requestId }), 'Conflict', 'RequestNoLongerPending');
    });
  });

  describe('UC-FMG-05 Review + fulfilment through UC-FMG-03', () => {
    const pending = async (requestedStatus: 'Enabled' | 'Disabled' = 'Enabled') => {
      const fa = await h.fx.facilityAdmin();
      const m = await h.fx.module();
      if (requestedStatus === 'Disabled') await h.fx.moduleStatus(fa.facilityId, m, 'Enabled');
      const { requestId } = await request.requestFacilityModuleChange(fa, { reason: 'test reason', moduleId: m, requestedStatus });
      return { fa, m, requestId };
    };

    it('approving changes only the request; UC-FMG-03 then fulfils it exactly once', async () => {
      const admin = await h.fx.central();
      const { fa, m, requestId } = await pending();
      await expect(review.reviewFacilityModuleChangeRequest(admin, { requestId, decision: 'Approved' })).resolves.toEqual({ requestId, status: 'Approved', approvedStatus: 'Enabled' });
      expect(await status(fa.facilityId, m)).toBeNull();

      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { reason: 'test reason', facilityId: fa.facilityId, moduleId: m, status: 'Removed', sourceRequestId: requestId }), 'Forbidden', 'RequestStatusMismatch');
      const r = await configure.configureFacilityModuleAvailability(admin, { facilityId: fa.facilityId, moduleId: m, status: 'Enabled', sourceRequestId: requestId });
      expect(r.fulfilledRequestId).toBe(requestId);
      expect(await req(requestId)).toMatchObject({ fulfilled_by: admin.userId });
      expect((await history(fa.facilityId, m))[0]).toMatchObject({ new_status: 'Enabled', source_request_id: requestId });
      await configure.configureFacilityModuleAvailability(admin, { reason: 'test reason', facilityId: fa.facilityId, moduleId: m, status: 'Disabled' });
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: fa.facilityId, moduleId: m, status: 'Enabled', sourceRequestId: requestId }), 'Conflict', 'RequestAlreadyFulfilled');
    });

    it('ModifiedApproved records a different approved status; Rejected records none and cannot be fulfilled', async () => {
      const admin = await h.fx.central();
      const a = await pending('Disabled');
      await review.reviewFacilityModuleChangeRequest(admin, { requestId: a.requestId, decision: 'ModifiedApproved', approvedStatus: 'Removed', note: 'retire it' });
      expect(await req(a.requestId)).toMatchObject({ status: 'ModifiedApproved', approved_status: 'Removed' });
      await configure.configureFacilityModuleAvailability(admin, { reason: 'test reason', facilityId: a.fa.facilityId, moduleId: a.m, status: 'Removed', sourceRequestId: a.requestId });

      const b = await pending();
      await review.reviewFacilityModuleChangeRequest(admin, { note: 'test reason', requestId: b.requestId, decision: 'Rejected' });
      expect(await req(b.requestId)).toMatchObject({ status: 'Rejected', approved_status: null });
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: b.fa.facilityId, moduleId: b.m, status: 'Enabled', sourceRequestId: b.requestId }), 'Conflict', 'RequestNotApproved');
      const other = await h.fx.facility();
      const c = await pending();
      await review.reviewFacilityModuleChangeRequest(admin, { requestId: c.requestId, decision: 'Approved' });
      await expectUseCaseError(configure.configureFacilityModuleAvailability(admin, { facilityId: other, moduleId: c.m, status: 'Enabled', sourceRequestId: c.requestId }), 'Forbidden', 'RequestTargetMismatch');
    });

    it('validates the decision, never overwrites a decided request, and refuses the requester and Facility Administrators', async () => {
      const [a1, a2] = [await h.fx.central(), await h.fx.central()];
      const { fa, requestId } = await pending();
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(a1, { note: 'test reason', requestId, decision: 'ModifiedApproved' }), 'Invalid', 'ApprovedStatusRequired');
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(a1, { note: 'test reason', requestId, decision: 'ModifiedApproved', approvedStatus: 'Enabled' }), 'Invalid', 'UseApprovedInstead');
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(a1, { requestId, decision: 'Approved', approvedStatus: 'Disabled' }), 'Invalid', 'ApprovedStatusOnlyWithModifiedApproved');
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(fa, { requestId, decision: 'Approved' }), 'Forbidden', 'WrongActor');

      const results = await Promise.allSettled([
        review.reviewFacilityModuleChangeRequest(a1, { requestId, decision: 'Approved' }),
        review.reviewFacilityModuleChangeRequest(a2, { note: 'test reason', requestId, decision: 'Rejected' }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'RequestNoLongerPending' } });

      // A requester who later holds a Central scope still cannot review their own request.
      const p = await pending();
      await h.pg.query(`UPDATE administrative_assignments SET revoked_at = now(), revoked_by = user_id WHERE user_id = $1`, [p.fa.userId]);
      await h.fx.scope(p.fa.userId, 'Central');
      await expectUseCaseError(review.reviewFacilityModuleChangeRequest(p.fa, { requestId: p.requestId, decision: 'Approved' }), 'Forbidden', 'ReviewerIsRequester');
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const admin = await h.fx.central();
      const { requestId } = await pending();
      await h.pg.query(`ALTER TABLE module_change_requests ADD CONSTRAINT tmp_block CHECK (reviewer_note IS DISTINCT FROM 'blocked') NOT VALID`);
      try {
        await expect(review.reviewFacilityModuleChangeRequest(admin, { requestId, decision: 'Approved', note: 'blocked' })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE module_change_requests DROP CONSTRAINT tmp_block`);
      }
      expect((await req(requestId)).status).toBe('Pending');
      expect(h.direct.find((r) => r.use_case_code === 'UC-FMG-05' && r.outcome === 'Failure')).toBeDefined();
    });
  });
});
