/** Frontend request rules: cancel (UC-AGA-03, UC-AGA-05) and the governance request queue. */
import { AccessChangeRequestService } from '../../src/aga/arg/access-change-request.service';
import { OnboardingRequestService } from '../../src/aga/arg/onboarding-request.service';
import { OnboardingReviewService } from '../../src/aga/arg/onboarding-review.service';
import { RequestQueueService } from '../../src/aga/arg/request-queue.service';
import { ModuleChangeRequestService } from '../../src/fmg/mag/module-change-request.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('Governance requests: cancel and queue (integration)', () => {
  let h: Harness;
  let onboarding: OnboardingRequestService;
  let accessChange: AccessChangeRequestService;
  let moduleChange: ModuleChangeRequestService;
  let queue: RequestQueueService;
  beforeAll(async () => {
    h = await startHarness();
    onboarding = h.get(OnboardingRequestService);
    accessChange = h.get(AccessChangeRequestService);
    moduleChange = h.get(ModuleChangeRequestService);
    queue = h.get(RequestQueueService);
  });
  afterAll(() => h.close());

  let n = 0;
  const onboard = async (fa: Awaited<ReturnType<Harness['fx']['facilityAdmin']>>) =>
    (await onboarding.requestFacilityUserOnboarding(fa, { email: `q${++n}-${Date.now()}@example.org`, displayName: 'Q', roleIds: [await h.fx.role()], permissionIds: [] })).requestId;
  const status = async (id: string) => (await h.pg.query(`SELECT status, cancelled_by FROM access_requests WHERE id = $1`, [id])).rows[0];

  describe('cancel', () => {
    it('UC-AGA-03: the requester cancels a Pending onboarding request; nobody else can; then it is final', async () => {
      const fa = await h.fx.facilityAdmin();
      const requestId = await onboard(fa);
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(await h.fx.facilityAdmin(fa.facilityId), { requestId }), 'NotFound', 'RequestNotFound');
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(await h.fx.facilityAdmin(), { requestId }), 'NotFound', 'RequestNotFound');
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(await h.fx.central(), { requestId }), 'Forbidden', 'WrongActor');
      await expect(onboarding.cancelFacilityUserOnboardingRequest(fa, { requestId })).resolves.toEqual({ requestId, status: 'Cancelled' });
      expect(await status(requestId)).toEqual({ status: 'Cancelled', cancelled_by: fa.userId });
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(fa, { requestId }), 'Conflict', 'RequestNoLongerPending');
      await expectUseCaseError(
        h.get(OnboardingReviewService).reviewFacilityUserOnboardingRequest(await h.fx.central(), { requestId, decision: 'Approved' }),
        'Conflict',
      );
      expect(h.direct.filter((r) => r.request_id === requestId || r.target?.id === requestId).map((r) => r.reason)).toEqual(
        expect.arrayContaining(['RequestNotFound', 'WrongActor', 'RequestNoLongerPending']),
      );
    });

    it('UC-AGA-05: an access change request is cancelled only through its own method', async () => {
      const fa = await h.fx.facilityAdmin();
      const u = await h.fx.user();
      await h.fx.affiliate(u, fa.facilityId);
      const { requestId } = await accessChange.requestFacilityUserAccessChange(fa, { userId: u, items: [{ action: 'AddRole', roleId: await h.fx.role() }], reason: 'cover' });
      // The onboarding cancel does not accept an access change request.
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(fa, { requestId }), 'NotFound', 'RequestNotFound');
      await expect(accessChange.cancelFacilityUserAccessChangeRequest(fa, { requestId })).resolves.toEqual({ requestId, status: 'Cancelled' });
      // A new request for the same user is allowed once the old one is cancelled.
      await accessChange.requestFacilityUserAccessChange(fa, { userId: u, items: [{ action: 'AddRole', roleId: await h.fx.role() }], reason: 'cover again' });
    });

    it('refuses a bad request id', async () => {
      const fa = await h.fx.facilityAdmin();
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(fa, { requestId: 'nope' }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(onboarding.cancelFacilityUserOnboardingRequest(fa, { requestId: '00000000-0000-7000-8000-000000000000' }), 'NotFound', 'RequestNotFound');
    });
  });

  describe('queue', () => {
    it('lists all three kinds with filters and paging; Super Admin sees every facility, Facility Admin only their own', async () => {
      const fa = await h.fx.facilityAdmin();
      const other = await h.fx.facilityAdmin();
      const a = await onboard(fa);
      const b = await onboard(fa);
      const { requestId: m } = await moduleChange.requestFacilityModuleChange(fa, { reason: 'r', moduleId: await h.fx.module(), requestedStatus: 'Enabled' });
      const elsewhere = await onboard(other);
      await onboarding.cancelFacilityUserOnboardingRequest(fa, { requestId: b });

      const mine = await queue.listGovernanceRequests(fa, {});
      expect(mine.total).toBe(3);
      expect(mine.requests.map((r) => r.id)).toEqual([a, b, m]);
      expect(mine.requests[2]).toMatchObject({ kind: 'ModuleChange', requestedStatus: 'Enabled', reason: 'r', facilityId: fa.facilityId });
      expect((await queue.listGovernanceRequests(fa, { status: 'Cancelled' })).requests.map((r) => r.id)).toEqual([b]);
      expect((await queue.listGovernanceRequests(fa, { kind: 'Onboarding', status: 'Pending' })).requests.map((r) => r.id)).toEqual([a]);
      const page = await queue.listGovernanceRequests(fa, { limit: 1, offset: 1 });
      expect(page).toMatchObject({ total: 3, requests: [{ id: b }] });
      await expectUseCaseError(queue.listGovernanceRequests(fa, { facilityId: other.facilityId }), 'Forbidden', 'WrongFacility');

      const central = await h.fx.central();
      const all = await queue.listGovernanceRequests(central, { facilityId: other.facilityId });
      expect(all.requests.map((r) => r.id)).toEqual([elsewhere]);
      expect((await queue.listGovernanceRequests(central, { limit: 200 })).total).toBeGreaterThanOrEqual(4);
      expect((await queue.listGovernanceRequests(central, { awaitingFulfilment: true, facilityId: fa.facilityId })).total).toBe(0);
    });

    it('refuses plain users and bad filters', async () => {
      await expectUseCaseError(queue.listGovernanceRequests(await h.fx.plainUser(), {}), 'Forbidden', 'WrongActor');
      await expectUseCaseError(queue.listGovernanceRequests(await h.fx.central(), { limit: 1000 }), 'Invalid', 'InvalidInput');
      await expectUseCaseError(queue.listGovernanceRequests(await h.fx.central(), { status: 'Open' }), 'Invalid', 'InvalidInput');
    });
  });
});
