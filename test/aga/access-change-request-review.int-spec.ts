/** UC-AGA-05 Request and UC-AGA-06 Review Facility User Access Change, fulfilled through UC-AGA-02. */
import { AccessAssignmentService } from '../../src/aga/ama/access-assignment.service';
import { AccessChangeRequestService } from '../../src/aga/arg/access-change-request.service';
import { AccessChangeReviewService } from '../../src/aga/arg/access-change-review.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-AGA-05 / UC-AGA-06 Access change requests (integration)', () => {
  let h: Harness;
  let request: AccessChangeRequestService;
  let review: AccessChangeReviewService;
  beforeAll(async () => {
    h = await startHarness();
    request = h.get(AccessChangeRequestService);
    review = h.get(AccessChangeReviewService);
  });
  afterAll(() => h.close());

  /** A Facility Administrator, and a user at their facility holding role r1 and a Grant override on p1. */
  const setup = async () => {
    const fa = await h.fx.facilityAdmin();
    const u = await h.fx.user();
    const uf = await h.fx.affiliate(u, fa.facilityId);
    const [r1, r2, p1, p2] = [await h.fx.role(), await h.fx.role(), await h.fx.permission(), await h.fx.permission()];
    await h.pg.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf, r1, fa.userId]);
    await h.pg.query(`INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, granted_by) VALUES ($1, $2, 'Grant', $3)`, [uf, p1, fa.userId]);
    return { fa, u, uf, r1, r2, p1, p2 };
  };
  const access = async (uf: string) => ({
    roles: (await h.pg.query(`SELECT role_id FROM access_assignments WHERE user_facility_id = $1 AND revoked_at IS NULL`, [uf])).rows.map((r) => r.role_id),
    overrides: (await h.pg.query(`SELECT permission_id, override_type FROM assignment_permission_overrides WHERE user_facility_id = $1 AND revoked_at IS NULL`, [uf])).rows.map(
      (r) => `${r.override_type}:${r.permission_id}`,
    ),
  });
  const items = async (id: string) =>
    (await h.pg.query(`SELECT id, origin, included, action, target_user_id, role_id, permission_id FROM access_request_items WHERE request_id = $1 ORDER BY origin::text, action::text`, [id])).rows;

  describe('UC-AGA-05', () => {
    it('records a Pending request (removals included) for a user at the facility, and changes nothing', async () => {
      const s = await setup();
      const before = await access(s.uf);
      const { requestId } = await request.requestFacilityUserAccessChange(s.fa, {
        userId: s.u,
        items: [{ action: 'RemoveRole', roleId: s.r1 }, { action: 'AddRole', roleId: s.r2 }, { action: 'RemoveOverride', permissionId: s.p1 }, { action: 'RevokePermission', permissionId: s.p2 }],
        reason: 'moved to night shift',
      });
      expect((await h.pg.query(`SELECT facility_id, request_type, status FROM access_requests WHERE id = $1`, [requestId])).rows[0]).toEqual({
        facility_id: s.fa.facilityId,
        request_type: 'AccessChange',
        status: 'Pending',
      });
      expect((await items(requestId)).every((i) => i.target_user_id === s.u && i.origin === 'Requested')).toBe(true);
      expect(await access(s.uf)).toEqual(before);
      expect((await h.outbox()).find((r) => r.request_id === requestId)).toMatchObject({ use_case_code: 'UC-AGA-05', facility_id: s.fa.facilityId });
    });

    it('only targets users already at the facility, never revealing whether others exist', async () => {
      const s = await setup();
      const elsewhere = await h.fx.user();
      await h.fx.affiliate(elsewhere, await h.fx.facility());
      for (const userId of [elsewhere, '00000000-0000-7000-8000-000000000000']) {
        await expectUseCaseError(request.requestFacilityUserAccessChange(s.fa, { userId, items: [{ action: 'AddRole', roleId: s.r2 }] }), 'NotFound', 'UserNotAssignedToFacility');
      }
    });

    it('refuses items that do not fit current access, duplicates, own access, administrators and the wrong actors', async () => {
      const s = await setup();
      const cases: [unknown, string, string][] = [
        [{ userId: s.u, items: [{ action: 'AddRole', roleId: s.r1 }] }, 'Conflict', 'RoleAlreadyAssigned'],
        [{ userId: s.u, items: [{ action: 'RemoveRole', roleId: s.r2 }] }, 'NotFound', 'RoleNotAssigned'],
        [{ userId: s.u, items: [{ action: 'GrantPermission', permissionId: s.p1 }] }, 'Conflict', 'OverrideAlreadyExists'],
        [{ userId: s.u, items: [{ action: 'RemoveOverride', permissionId: s.p2 }] }, 'NotFound', 'OverrideNotFound'],
        [{ userId: s.u, items: [{ action: 'AddRole', roleId: s.r2 }, { action: 'AddRole', roleId: s.r2 }] }, 'Invalid', 'DuplicateItem'],
        [{ userId: s.u, items: [] }, 'Invalid', 'InvalidInput'],
        [{ userId: s.u, items: [{ action: 'CreateUser' }] }, 'Invalid', 'InvalidInput'],
        [{ userId: s.u, facilityId: s.fa.facilityId, items: [{ action: 'AddRole', roleId: s.r2 }] }, 'Invalid', 'InvalidInput'],
        [{ userId: s.fa.userId, items: [{ action: 'AddRole', roleId: s.r2 }] }, 'Forbidden', 'CannotRequestOwnAccessChange'],
      ];
      for (const [input, kind, code] of cases) await expectUseCaseError(request.requestFacilityUserAccessChange(s.fa, input), kind, code);

      await request.requestFacilityUserAccessChange(s.fa, { userId: s.u, items: [{ action: 'AddRole', roleId: s.r2 }] });
      await expectUseCaseError(request.requestFacilityUserAccessChange(s.fa, { userId: s.u, items: [{ action: 'RemoveRole', roleId: s.r1 }] }), 'Conflict', 'DuplicatePendingRequest');

      const admin = await h.fx.user();
      await h.fx.affiliate(admin, s.fa.facilityId);
      await h.fx.scope(admin, 'Central');
      await expectUseCaseError(request.requestFacilityUserAccessChange(s.fa, { userId: admin, items: [{ action: 'AddRole', roleId: s.r2 }] }), 'Forbidden', 'TargetIsAdministrator');
      for (const caller of [await h.fx.central(), await h.fx.plainUser()]) {
        await expectUseCaseError(request.requestFacilityUserAccessChange(caller, { userId: s.u, items: [{ action: 'AddRole', roleId: s.r2 }] }), 'Forbidden', 'WrongActor');
      }
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const s = await setup();
      await h.pg.query(`ALTER TABLE access_request_items ADD CONSTRAINT tmp_block CHECK (role_id IS DISTINCT FROM '${s.r2}') NOT VALID`);
      try {
        await expect(request.requestFacilityUserAccessChange(s.fa, { userId: s.u, items: [{ action: 'AddRole', roleId: s.r2 }] })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE access_request_items DROP CONSTRAINT tmp_block`);
      }
      expect((await h.pg.query(`SELECT count(*)::int AS n FROM access_requests WHERE facility_id = $1`, [s.fa.facilityId])).rows[0].n).toBe(0);
      expect(h.direct.find((r) => r.use_case_code === 'UC-AGA-05' && r.outcome === 'Failure')).toBeDefined();
    });
  });

  describe('UC-AGA-06 (+ fulfilment through UC-AGA-02)', () => {
    const pending = async () => {
      const s = await setup();
      const { requestId } = await request.requestFacilityUserAccessChange(s.fa, { userId: s.u, items: [{ action: 'RemoveRole', roleId: s.r1 }, { action: 'AddRole', roleId: s.r2 }] });
      return { ...s, requestId };
    };

    it('approval changes only the request; UC-AGA-02 then applies exactly the approved items once', async () => {
      const admin = await h.fx.central();
      const s = await pending();
      const before = await access(s.uf);
      await expect(review.reviewFacilityUserAccessChangeRequest(admin, { requestId: s.requestId, decision: 'Approved' })).resolves.toEqual({ requestId: s.requestId, status: 'Approved' });
      expect(await access(s.uf)).toEqual(before);

      const assign = h.get(AccessAssignmentService);
      await assign.assignUserAccess(admin, { reason: 'test reason',
        userId: s.u,
        facilityId: s.fa.facilityId,
        sourceRequestId: s.requestId,
        changes: [{ type: 'RemoveRole', roleId: s.r1 }, { type: 'AddRole', roleId: s.r2 }],
      });
      expect((await access(s.uf)).roles).toEqual([s.r2]);
      expect((await h.pg.query(`SELECT fulfilled_by FROM access_requests WHERE id = $1`, [s.requestId])).rows[0].fulfilled_by).toBe(admin.userId);
    });

    it('ModifiedApproved drops and adds items for the same user, keeping the originals', async () => {
      const admin = await h.fx.central();
      const s = await pending();
      const remove = (await items(s.requestId)).find((i) => i.action === 'RemoveRole')!;
      await review.reviewFacilityUserAccessChangeRequest(admin, { note: 'test reason',
        requestId: s.requestId,
        decision: 'ModifiedApproved',
        excludeItemIds: [remove.id],
        addItems: [{ action: 'RevokePermission', permissionId: s.p2 }],
      });
      expect((await items(s.requestId)).map((i) => [i.origin, i.included, i.action, i.target_user_id])).toEqual([
        ['Requested', true, 'AddRole', s.u],
        ['Requested', false, 'RemoveRole', s.u],
        ['Reviewer', true, 'RevokePermission', s.u],
      ]);
    });

    it('validates the decision, never overwrites, and refuses the wrong actors and request types', async () => {
      const [a1, a2] = [await h.fx.central(), await h.fx.central()];
      const s = await pending();
      const all = await items(s.requestId);
      const cases: [unknown, string][] = [
        [{ requestId: s.requestId, decision: 'ModifiedApproved', note: 'why' }, 'ModificationRequired'],
        [{ requestId: s.requestId, decision: 'Rejected' }, 'ReasonRequired'],
        [{ requestId: s.requestId, decision: 'Approved', excludeItemIds: [all[0]!.id] }, 'ModificationsOnlyWithModifiedApproved'],
        [{ requestId: s.requestId, decision: 'ModifiedApproved', note: 'why', excludeItemIds: all.map((i) => i.id) }, 'NoItemsLeft'],
        [{ requestId: s.requestId, decision: 'ModifiedApproved', note: 'why', excludeItemIds: ['00000000-0000-7000-8000-000000000000'] }, 'ItemNotInRequest'],
        [{ requestId: s.requestId, decision: 'ModifiedApproved', note: 'why', addItems: [{ action: 'AddRole', roleId: s.r2 }] }, 'DuplicateItem'],
      ];
      for (const [input, code] of cases) await expectUseCaseError(review.reviewFacilityUserAccessChangeRequest(a1, input), 'Invalid', code);
      await expectUseCaseError(review.reviewFacilityUserAccessChangeRequest(a1, { note: 'test reason', requestId: s.requestId, decision: 'ModifiedApproved', addItems: [{ action: 'AddRole', roleId: s.r1 }] }), 'Conflict', 'RoleAlreadyAssigned');
      await expectUseCaseError(review.reviewFacilityUserAccessChangeRequest(s.fa, { requestId: s.requestId, decision: 'Approved' }), 'Forbidden', 'WrongActor');

      const results = await Promise.allSettled([
        review.reviewFacilityUserAccessChangeRequest(a1, { requestId: s.requestId, decision: 'Approved' }),
        review.reviewFacilityUserAccessChangeRequest(a2, { note: 'test reason', requestId: s.requestId, decision: 'Rejected' }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'RequestNoLongerPending' } });

      const p = await pending();
      await h.pg.query(`UPDATE administrative_assignments SET revoked_at = now(), revoked_by = user_id WHERE user_id = $1`, [p.fa.userId]);
      await h.fx.scope(p.fa.userId, 'Central');
      await expectUseCaseError(review.reviewFacilityUserAccessChangeRequest(p.fa, { requestId: p.requestId, decision: 'Approved' }), 'Forbidden', 'ReviewerIsRequester');

      const onboarding = (await h.pg.query(`INSERT INTO access_requests (facility_id, request_type, requested_by) VALUES ($1, 'Onboarding', $2) RETURNING id`, [p.fa.facilityId, await h.fx.user()])).rows[0].id;
      await expectUseCaseError(review.reviewFacilityUserAccessChangeRequest(a1, { requestId: onboarding, decision: 'Approved' }), 'Invalid', 'WrongRequestType');
    });

    it('rolls back and audits Failure when persistence fails', async () => {
      const admin = await h.fx.central();
      const s = await pending();
      await h.pg.query(`ALTER TABLE access_requests ADD CONSTRAINT tmp_block CHECK (reviewer_note IS DISTINCT FROM 'blocked') NOT VALID`);
      try {
        await expect(review.reviewFacilityUserAccessChangeRequest(admin, { requestId: s.requestId, decision: 'Rejected', note: 'blocked' })).rejects.toThrow(/tmp_block/);
      } finally {
        await h.pg.query(`ALTER TABLE access_requests DROP CONSTRAINT tmp_block`);
      }
      expect((await h.pg.query(`SELECT status FROM access_requests WHERE id = $1`, [s.requestId])).rows[0].status).toBe('Pending');
      expect(h.direct.find((r) => r.use_case_code === 'UC-AGA-06' && r.outcome === 'Failure')).toBeDefined();
    });
  });
});
