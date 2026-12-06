/** UC-IAL-01 Create User Account (Central Administrator, and Facility Administrator per decision 14). */
import { AccessAssignmentService } from '../../src/aga/ama/access-assignment.service';
import { OnboardingRequestService } from '../../src/aga/arg/onboarding-request.service';
import { OnboardingReviewService } from '../../src/aga/arg/onboarding-review.service';
import { OTP_DELIVERY, type OtpMessage } from '../../src/ass/acm/otp-delivery';
import { RecoveryService } from '../../src/ass/acm/recovery.service';
import { AuthenticationService } from '../../src/ass/acm/authentication.service';
import { UserAccountService } from '../../src/ial/user-account.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-IAL-01 Create User Account (integration)', () => {
  let h: Harness;
  let svc: UserAccountService;
  const sent: OtpMessage[] = [];
  beforeAll(async () => {
    h = await startHarness([{ provide: OTP_DELIVERY, useValue: { send: async (m: OtpMessage) => void sent.push(m) } }]);
    svc = h.get(UserAccountService);
  });
  afterAll(() => h.close());

  let n = 0;
  const email = () => `new${++n}-${Date.now()}@example.test`;
  const userRow = async (id: string) => (await h.pg.query(`SELECT email, display_name, mobile_number, status, created_by FROM users WHERE id = $1`, [id])).rows[0];
  const count = async (sql: string, p: unknown[] = []) => (await h.pg.query(sql, p)).rows[0].n as number;

  it('creates an Active account with profile and recovery channel, no credential and no access; audited', async () => {
    const admin = await h.fx.central();
    const e = email();
    const r = await svc.createUserAccount(admin, {
      email: e.toUpperCase(),
      displayName: 'Maria Santos',
      mobileNumber: '+639171234567',
      profile: { profession: 'Nurse', licenseNumber: `PRC-${n}-${Date.now()}`, specialty: 'Pediatrics' },
    });
    expect(r).toEqual({ userId: expect.any(String), email: e, credentialSetupRequired: true });
    expect(await userRow(r.userId)).toEqual({ email: e, display_name: 'Maria Santos', mobile_number: '+639171234567', status: 'Active', created_by: admin.userId });
    expect((await h.pg.query(`SELECT profession, specialty FROM user_professional_profiles WHERE user_id = $1`, [r.userId])).rows[0]).toEqual({ profession: 'Nurse', specialty: 'Pediatrics' });
    expect(await count(`SELECT count(*)::int AS n FROM user_credentials WHERE user_id = $1`, [r.userId])).toBe(0);
    expect(await count(`SELECT count(*)::int AS n FROM user_facilities WHERE user_id = $1`, [r.userId])).toBe(0);
    expect((await h.outbox()).find((x) => x.use_case_code === 'UC-IAL-01' && x.target?.id === r.userId)).toMatchObject({ outcome: 'Success', after: { credential: 'NotSet' } });
  });

  it('the new user sets their first password through UC-ASS-02, then can sign in', async () => {
    const admin = await h.fx.central();
    const e = email();
    await svc.createUserAccount(admin, { email: e, displayName: 'First Login' });
    const auth = h.get(AuthenticationService);
    const client = { ip: null, userAgent: null };
    expect(await auth.authenticateUser({ email: e, password: 'whatever whatever', client })).toEqual({ outcome: 'InvalidCredentials' });

    sent.length = 0;
    const recovery = h.get(RecoveryService);
    const { challengeId } = await recovery.startAccountRecovery({ email: e });
    await recovery.completeAccountRecovery({ challengeId, code: sent[0]!.code, newPassword: 'my own first passphrase' });
    expect((await auth.authenticateUser({ email: e, password: 'my own first passphrase', client })).outcome).toBe('Authenticated');
  });

  it('lets a Facility Administrator create accounts, recorded against their facility', async () => {
    const fa = await h.fx.facilityAdmin();
    const r = await svc.createUserAccount(fa, { email: email(), displayName: 'Facility Hire' });
    expect((await userRow(r.userId)).created_by).toBe(fa.userId);
    expect((await h.outbox()).find((x) => x.use_case_code === 'UC-IAL-01' && x.target?.id === r.userId)).toMatchObject({ facility_id: fa.facilityId });
  });

  it('refuses duplicate emails case-insensitively, and duplicate license numbers', async () => {
    const admin = await h.fx.central();
    const e = email();
    await svc.createUserAccount(admin, { email: e, displayName: 'A', profile: { licenseNumber: `LIC-${e}` } });
    await expectUseCaseError(svc.createUserAccount(admin, { email: e.toUpperCase(), displayName: 'B' }), 'Conflict', 'EmailTaken');
    await expectUseCaseError(svc.createUserAccount(admin, { email: email(), displayName: 'C', profile: { licenseNumber: `LIC-${e}` } }), 'Conflict', 'LicenseNumberTaken');
    expect(await count(`SELECT count(*)::int AS n FROM users WHERE display_name = 'C'`)).toBe(0);
  });

  it('refuses plain users and app sessions, and fields outside account creation', async () => {
    await expectUseCaseError(svc.createUserAccount(await h.fx.plainUser(), { email: email(), displayName: 'X' }), 'Forbidden', 'WrongActor');
    const u = await h.fx.user();
    await h.fx.scope(u, 'Central');
    const app = await h.fx.session(u, { serviceId: await h.fx.service() });
    await expectUseCaseError(svc.createUserAccount(app, { email: email(), displayName: 'X' }), 'Forbidden', 'AppSessionNotAllowed');
    const admin = await h.fx.central();
    for (const bad of [
      { email: email(), displayName: 'X', password: 'set by admin' },
      { email: email(), displayName: 'X', status: 'Deactivated' },
      { email: email(), displayName: 'X', roleIds: [] },
      { email: email(), displayName: 'X', facilityId: await h.fx.facility() },
      { email: 'not-an-email', displayName: 'X' },
      { email: email(), displayName: ' ' },
      { email: email(), displayName: 'X', mobileNumber: 'call me' },
    ]) {
      await expectUseCaseError(svc.createUserAccount(admin, bad), 'Invalid', 'InvalidInput');
    }
    expect(JSON.stringify(h.direct)).not.toContain('set by admin');
  });

  describe('fulfilling an approved onboarding request', () => {
    const approved = async (decision: 'Approved' | 'Rejected' = 'Approved') => {
      const fa = await h.fx.facilityAdmin();
      const role = await h.fx.role();
      const e = email();
      const { requestId } = await h.get(OnboardingRequestService).requestFacilityUserOnboarding(fa, { email: e, displayName: 'Onboard Me', roleIds: [role] });
      const reviewer = await h.fx.central();
      await h.get(OnboardingReviewService).reviewFacilityUserOnboardingRequest(reviewer, { requestId, decision });
      return { fa, role, e, requestId };
    };
    const fulfilled = async (id: string) => (await h.pg.query(`SELECT fulfilled_at, fulfilled_by FROM access_requests WHERE id = $1`, [id])).rows[0];

    it('request → review → create (UC-IAL-01) → assign (UC-AGA-02): fulfilled exactly once, at the end', async () => {
      const { fa, role, e, requestId } = await approved();
      const admin = await h.fx.central();
      const { userId } = await svc.createUserAccount(admin, { email: e, displayName: 'Onboard Me', sourceRequestId: requestId });
      expect((await fulfilled(requestId)).fulfilled_at).toBeNull();
      expect((await h.outbox()).find((x) => x.use_case_code === 'UC-IAL-01' && x.request_id === requestId)).toMatchObject({ facility_id: fa.facilityId });

      const assign = h.get(AccessAssignmentService);
      await assign.assignUserAccess(admin, { userId, facilityId: fa.facilityId, sourceRequestId: requestId, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role }] });
      expect(await fulfilled(requestId)).toMatchObject({ fulfilled_by: admin.userId });
      await expectUseCaseError(svc.createUserAccount(admin, { email: email(), displayName: 'Again', sourceRequestId: requestId }), 'Conflict', 'RequestAlreadyFulfilled');
    });

    it('refuses a rejected request, another email, a Facility Administrator fulfilling, and an unknown request', async () => {
      const admin = await h.fx.central();
      const rejected = await approved('Rejected');
      await expectUseCaseError(svc.createUserAccount(admin, { email: rejected.e, displayName: 'X', sourceRequestId: rejected.requestId }), 'Conflict', 'RequestNotApproved');
      const ok = await approved();
      await expectUseCaseError(svc.createUserAccount(admin, { email: email(), displayName: 'X', sourceRequestId: ok.requestId }), 'Forbidden', 'RequestTargetMismatch');
      await expectUseCaseError(svc.createUserAccount(ok.fa, { email: ok.e, displayName: 'X', sourceRequestId: ok.requestId }), 'Forbidden', 'FulfilmentIsCentralOnly');
      await expectUseCaseError(svc.createUserAccount(admin, { email: email(), displayName: 'X', sourceRequestId: '00000000-0000-7000-8000-000000000000' }), 'NotFound', 'RequestNotFound');
      expect(await count(`SELECT count(*)::int AS n FROM users WHERE email IN ($1, $2)`, [rejected.e, ok.e])).toBe(0);
    });
  });

  it('rolls back and audits Failure when persistence fails (no half-created account)', async () => {
    const admin = await h.fx.central();
    const e = email();
    await h.pg.query(`ALTER TABLE user_professional_profiles ADD CONSTRAINT tmp_block CHECK (profession IS DISTINCT FROM 'Blocked') NOT VALID`);
    try {
      await expect(svc.createUserAccount(admin, { email: e, displayName: 'X', profile: { profession: 'Blocked' } })).rejects.toThrow(/tmp_block/);
    } finally {
      await h.pg.query(`ALTER TABLE user_professional_profiles DROP CONSTRAINT tmp_block`);
    }
    expect(await count(`SELECT count(*)::int AS n FROM users WHERE email = $1`, [e])).toBe(0);
    expect(h.direct.find((r) => r.use_case_code === 'UC-IAL-01' && r.outcome === 'Failure')).toBeDefined();
  });
});
