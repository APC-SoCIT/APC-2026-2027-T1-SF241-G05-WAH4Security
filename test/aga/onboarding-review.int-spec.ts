/** UC-AGA-04 Review Facility User Onboarding Request. */
import { OnboardingRequestService } from '../../src/aga/arg/onboarding-request.service';
import { OnboardingReviewService } from '../../src/aga/arg/onboarding-review.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-AGA-04 Review Facility User Onboarding Request (integration)', () => {
  let h: Harness;
  let submit: OnboardingRequestService;
  let svc: OnboardingReviewService;
  beforeAll(async () => {
    h = await startHarness();
    submit = h.get(OnboardingRequestService);
    svc = h.get(OnboardingReviewService);
  });
  afterAll(() => h.close());

  let n = 0;
  const pending = async (roleIds: string[] = [], permissionIds: string[] = []) => {
    const fa = await h.fx.facilityAdmin();
    const { requestId } = await submit.requestFacilityUserOnboarding(fa, { email: `p${++n}-${Date.now()}@example.org`, displayName: 'P', roleIds, permissionIds });
    return { fa, requestId };
  };
  const req = async (id: string) => (await h.pg.query(`SELECT status, reviewed_by, reviewer_note, fulfilled_at FROM access_requests WHERE id = $1`, [id])).rows[0];
  const items = async (id: string) =>
    (await h.pg.query(`SELECT id, origin, included, action, role_id, permission_id FROM access_request_items WHERE request_id = $1 ORDER BY origin::text, action::text`, [id])).rows;
  const totals = async () =>
    (await h.pg.query(`SELECT (SELECT count(*) FROM users)::int AS users, (SELECT count(*) FROM user_facilities)::int AS uf, (SELECT count(*) FROM access_assignments)::int AS aa, (SELECT count(*) FROM assignment_permission_overrides)::int AS ov`)).rows[0];

  it('approves and rejects, recording only the decision: no account and no access are created (rule 2)', async () => {
    const admin = await h.fx.central();
    const a = await pending([await h.fx.role()]);
    const b = await pending();
    const before = await totals();

    await expect(svc.reviewFacilityUserOnboardingRequest(admin, { requestId: a.requestId, decision: 'Approved', note: 'ok' })).resolves.toEqual({ requestId: a.requestId, status: 'Approved' });
    await svc.reviewFacilityUserOnboardingRequest(admin, { requestId: b.requestId, decision: 'Rejected', note: 'not on staff list' });

    expect(await req(a.requestId)).toEqual({ status: 'Approved', reviewed_by: admin.userId, reviewer_note: 'ok', fulfilled_at: null });
    expect((await req(b.requestId)).status).toBe('Rejected');
    expect(await totals()).toEqual(before);
    expect((await h.outbox()).find((r) => r.use_case_code === 'UC-AGA-04' && r.request_id === a.requestId)).toMatchObject({
      outcome: 'Success',
      before: { status: 'Pending' },
      after: { status: 'Approved' },
    });
  });

  it('ModifiedApproved keeps the original items (dropped ones excluded) alongside the reviewer’s additions', async () => {
    const admin = await h.fx.central();
    const [r1, r2, p1] = [await h.fx.role(), await h.fx.role(), await h.fx.permission()];
    const { requestId } = await pending([r1]);
    const addRole = (await items(requestId)).find((i) => i.action === 'AddRole')!;
    const before = await totals();

    await svc.reviewFacilityUserOnboardingRequest(admin, { note: 'test reason',
      requestId,
      decision: 'ModifiedApproved',
      excludeItemIds: [addRole.id],
      addItems: [{ action: 'AddRole', roleId: r2 }, { action: 'GrantPermission', permissionId: p1 }],
    });
    const after = await items(requestId);
    expect(after.map((i) => [i.origin, i.included, i.action, i.role_id ?? i.permission_id])).toEqual([
      ['Requested', false, 'AddRole', r1],
      ['Requested', true, 'CreateUser', null],
      ['Reviewer', true, 'AddRole', r2],
      ['Reviewer', true, 'GrantPermission', p1],
    ]);
    expect((await req(requestId)).status).toBe('ModifiedApproved');
    expect(await totals()).toEqual(before);
  });

  it('validates the decision shape', async () => {
    const admin = await h.fx.central();
    const r = await h.fx.role();
    const { requestId } = await pending([r]);
    const create = (await items(requestId)).find((i) => i.action === 'CreateUser')!;
    const cases: [unknown, string][] = [
      [{ requestId, decision: 'ModifiedApproved', note: 'why' }, 'ModificationRequired'],
      [{ requestId, decision: 'Rejected' }, 'ReasonRequired'],
      [{ requestId, decision: 'Approved', addItems: [{ action: 'AddRole', roleId: await h.fx.role() }] }, 'ModificationsOnlyWithModifiedApproved'],
      [{ requestId, decision: 'ModifiedApproved', note: 'why', excludeItemIds: [create.id] }, 'CannotExcludeCreateUser'],
      [{ requestId, decision: 'ModifiedApproved', note: 'why', excludeItemIds: ['00000000-0000-7000-8000-000000000000'] }, 'ItemNotInRequest'],
      [{ requestId, decision: 'ModifiedApproved', note: 'why', addItems: [{ action: 'AddRole', roleId: r }] }, 'DuplicateItem'],
      [{ requestId, decision: 'Maybe' }, 'InvalidInput'],
      [{ requestId, decision: 'ModifiedApproved', note: 'why', addItems: [{ action: 'CreateUser' }] }, 'InvalidInput'],
    ];
    for (const [input, code] of cases) await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(admin, input), 'Invalid', code);
    expect((await req(requestId)).status).toBe('Pending');
    expect((await items(requestId)).every((i) => i.included && i.origin === 'Requested')).toBe(true);
  });

  it('never overwrites a decided request: a second review gets RequestNoLongerPending', async () => {
    const [a1, a2] = [await h.fx.central(), await h.fx.central()];
    const { requestId } = await pending();
    await svc.reviewFacilityUserOnboardingRequest(a1, { note: 'test reason', requestId, decision: 'Rejected' });
    await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(a2, { requestId, decision: 'Approved' }), 'Conflict', 'RequestNoLongerPending');
    expect(await req(requestId)).toMatchObject({ status: 'Rejected', reviewed_by: a1.userId });
  });

  it('two concurrent reviews: exactly one wins', async () => {
    const [a1, a2] = [await h.fx.central(), await h.fx.central()];
    const { requestId } = await pending();
    const results = await Promise.allSettled([
      svc.reviewFacilityUserOnboardingRequest(a1, { requestId, decision: 'Approved' }),
      svc.reviewFacilityUserOnboardingRequest(a2, { note: 'test reason', requestId, decision: 'Rejected' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'RequestNoLongerPending' } });
  });

  it('refuses the requester as reviewer, Facility Administrators, plain users, unknown and non-onboarding requests', async () => {
    const { fa, requestId } = await pending();
    await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(fa, { requestId, decision: 'Approved' }), 'Forbidden', 'WrongActor');
    await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(await h.fx.plainUser(), { requestId, decision: 'Approved' }), 'Forbidden', 'WrongActor');

    // A requester who has since become a Central Administrator still cannot review their own request.
    await h.pg.query(`UPDATE administrative_assignments SET revoked_at = now(), revoked_by = user_id WHERE user_id = $1`, [fa.userId]);
    await h.fx.scope(fa.userId, 'Central');
    await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(fa, { requestId, decision: 'Approved' }), 'Forbidden', 'ReviewerIsRequester');

    const admin = await h.fx.central();
    await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(admin, { requestId: '00000000-0000-7000-8000-000000000000', decision: 'Approved' }), 'NotFound', 'RequestNotFound');
    const change = (
      await h.pg.query(`INSERT INTO access_requests (facility_id, request_type, requested_by) VALUES ($1, 'AccessChange', $2) RETURNING id`, [await h.fx.facility(), await h.fx.user()])
    ).rows[0].id;
    await expectUseCaseError(svc.reviewFacilityUserOnboardingRequest(admin, { requestId: change, decision: 'Approved' }), 'Invalid', 'WrongRequestType');
    expect((await req(requestId)).status).toBe('Pending');
  });

  it('rolls back and audits Failure when persistence fails', async () => {
    const admin = await h.fx.central();
    const { requestId } = await pending();
    await h.pg.query(`ALTER TABLE access_requests ADD CONSTRAINT tmp_block CHECK (reviewer_note IS DISTINCT FROM 'blocked') NOT VALID`);
    try {
      await expect(svc.reviewFacilityUserOnboardingRequest(admin, { requestId, decision: 'Approved', note: 'blocked' })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE access_requests DROP CONSTRAINT tmp_block`);
    }
    expect((await req(requestId)).status).toBe('Pending');
    expect(h.direct.find((r) => r.use_case_code === 'UC-AGA-04' && r.outcome === 'Failure' && r.target?.id === requestId)).toBeDefined();
  });
});
