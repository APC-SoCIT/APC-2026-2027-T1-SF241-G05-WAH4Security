/** UC-IAL-01 Create User Account (Central Administrator, and Facility Administrator per decision 14). */
import { AccessAssignmentService } from '../../src/aga/ama/access-assignment.service';
import { OnboardingRequestService } from '../../src/aga/arg/onboarding-request.service';
import { OnboardingReviewService } from '../../src/aga/arg/onboarding-review.service';
import { OTP_DELIVERY, type OtpMessage } from '../../src/ass/acm/otp-delivery';
import { RecoveryService } from '../../src/ass/acm/recovery.service';
import { AuthenticationService } from '../../src/ass/acm/authentication.service';
import { ACTIVATION_DELIVERY, type ActivationMessage } from '../../src/ial/activation-delivery';
import { ActivationService } from '../../src/ial/activation.service';
import { UserAccountService } from '../../src/ial/user-account.service';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

describe('UC-IAL-01 Create User Account (integration)', () => {
  let h: Harness;
  let svc: UserAccountService;
  const sent: OtpMessage[] = [];
  const links: ActivationMessage[] = [];
  let failDelivery = false;
  beforeAll(async () => {
    h = await startHarness([
      { provide: OTP_DELIVERY, useValue: { send: async (m: OtpMessage) => void sent.push(m) } },
      {
        provide: ACTIVATION_DELIVERY,
        useValue: {
          send: async (m: ActivationMessage) => {
            if (failDelivery) throw new Error('smtp down');
            links.push(m);
          },
        },
      },
    ]);
    svc = h.get(UserAccountService);
  });
  afterAll(() => h.close());

  let n = 0;
  const email = () => `new${++n}-${Date.now()}@example.test`;
  const userRow = async (id: string) => (await h.pg.query(`SELECT email, display_name, mobile_number, status, created_by FROM users WHERE id = $1`, [id])).rows[0];
  const count = async (sql: string, p: unknown[] = []) => (await h.pg.query(sql, p)).rows[0].n as number;

  it('creates a Pending Activation account with profile, no credential and no access, and emails an activation link; audited', async () => {
    const admin = await h.fx.central();
    const e = email();
    const r = await svc.createUserAccount(admin, {
      email: e.toUpperCase(),
      displayName: 'Maria Santos',
      mobileNumber: '+639171234567',
      profile: { profession: 'Nurse', licenseNumber: `PRC-${n}-${Date.now()}`, specialty: 'Pediatrics' },
    });
    expect(r).toEqual({ userId: expect.any(String), email: e, status: 'PendingActivation', activationEmail: 'Sent' });
    expect(await userRow(r.userId)).toEqual({ email: e, display_name: 'Maria Santos', mobile_number: '+639171234567', status: 'PendingActivation', created_by: admin.userId });
    expect((await h.pg.query(`SELECT profession, specialty FROM user_professional_profiles WHERE user_id = $1`, [r.userId])).rows[0]).toEqual({ profession: 'Nurse', specialty: 'Pediatrics' });
    expect(await count(`SELECT count(*)::int AS n FROM user_credentials WHERE user_id = $1`, [r.userId])).toBe(0);
    expect(await count(`SELECT count(*)::int AS n FROM user_facilities WHERE user_id = $1`, [r.userId])).toBe(0);
    const link = links.find((l) => l.to === e)!;
    const row = (await h.pg.query(`SELECT token_hash, email_result, resend_count, expires_at - created_at AS ttl FROM account_activation_links WHERE user_id = $1`, [r.userId])).rows[0];
    expect(row).toMatchObject({ email_result: 'Sent', resend_count: 0, ttl: expect.objectContaining({ days: 3 }) });
    expect(row.token_hash).not.toBe(link.token); // only the hash is stored
    const audit = (await h.outbox()).find((x) => x.use_case_code === 'UC-IAL-01' && x.target?.id === r.userId);
    expect(audit).toMatchObject({ outcome: 'Success', after: { credential: 'NotSet', status: 'PendingActivation', activation_link: { email_result: 'Sent' } } });
    expect(JSON.stringify([await h.outbox(), h.direct])).not.toContain(link.token);
  });

  it('takes the client form fields (split names, sex, birthday, designation, employer) and DPS/TAC acceptance', async () => {
    const admin = await h.fx.central();
    const e = email();
    const r = await svc.createUserAccount(admin, {
      email: e, lastName: 'Dela Cruz', firstName: 'Juan', middleName: 'Santos', sex: 'Male', birthday: '1990-01-31',
      designation: 'Nurse II', employer: 'Example Employer', mobileNumber: '0917 123 4567', acceptedPolicies: true,
    });
    const u = (await h.pg.query(`SELECT display_name, last_name, first_name, middle_name, sex, to_char(birth_date, 'YYYY-MM-DD') AS b, designation, employer, mobile_number FROM users WHERE id = $1`, [r.userId])).rows[0];
    expect(u).toEqual({ display_name: 'Juan Santos Dela Cruz', last_name: 'Dela Cruz', first_name: 'Juan', middle_name: 'Santos', sex: 'Male', b: '1990-01-31', designation: 'Nurse II', employer: 'Example Employer', mobile_number: '09171234567' });
    expect((await h.pg.query(`SELECT document FROM policy_acceptances WHERE user_id = $1 ORDER BY document`, [r.userId])).rows.map((x) => x.document)).toEqual(['DataPrivacyStatement', 'TermsAndConditions']);
    for (const bad of [{ birthday: '2999-01-01' }, { birthday: '1990-02-30' }, { sex: 'Other' }, { acceptedPolicies: false }, { firstName: undefined }]) {
      await expectUseCaseError(svc.createUserAccount(admin, { email: email(), lastName: 'X', firstName: 'Y', ...bad }), 'Invalid', 'InvalidInput');
    }
  });

  it('the new user opens the activation link and sets their own password (single use), then can sign in; recovery is refused meanwhile', async () => {
    const admin = await h.fx.central();
    const e = email();
    await svc.createUserAccount(admin, { email: e, displayName: 'First Login' });
    const auth = h.get(AuthenticationService);
    const client = { ip: null, userAgent: null };
    expect(await auth.authenticateUser({ email: e, password: 'whatever whatever', client })).toEqual({ outcome: 'InvalidCredentials' });

    sent.length = 0;
    await h.get(RecoveryService).startAccountRecovery({ email: e }); // silently refused for a Pending account
    expect(sent).toHaveLength(0);
    expect(h.direct.at(-1)).toMatchObject({ use_case_code: 'UC-ASS-02', outcome: 'Denied', reason: 'AccountPendingActivation' });

    const activation = h.get(ActivationService);
    const token = links.find((l) => l.to === e)!.token;
    expect(await activation.openActivationLink({ token })).toEqual({ email: expect.stringMatching(/^n\*\*\*@example\.test$/), expiresAt: expect.any(Date) });
    await expectUseCaseError(activation.activateAccount({ token, newPassword: 'short' }), 'Invalid', 'InvalidInput');
    await activation.activateAccount({ token, newPassword: 'my own first passphrase' });
    expect((await h.pg.query(`SELECT status FROM users WHERE email = $1`, [e])).rows[0].status).toBe('Active');
    // The password is set: NoPortalAccess is only answered after a correct password (not an administrator).
    expect((await auth.authenticateUser({ email: e, password: 'my own first passphrase', client })).outcome).toBe('NoPortalAccess');
    // Single use.
    await expectUseCaseError(activation.activateAccount({ token, newPassword: 'another passphrase!' }), 'Forbidden', 'InvalidOrExpiredLink');
    await expectUseCaseError(activation.openActivationLink({ token }), 'Forbidden', 'InvalidOrExpiredLink');
    await expectUseCaseError(activation.openActivationLink({ token: 'A'.repeat(43) }), 'Forbidden', 'InvalidOrExpiredLink');
  });

  it('refuses an expired link; a failed send is recorded and a resend supersedes the old link', async () => {
    const admin = await h.fx.central();
    const e = email();
    failDelivery = true;
    let r;
    try {
      r = await svc.createUserAccount(admin, { email: e, displayName: 'Bounced' });
    } finally {
      failDelivery = false;
    }
    expect(r.activationEmail).toBe('Failed');
    const activation = h.get(ActivationService);
    const resent = await activation.resendActivationLink(admin, { userId: r.userId });
    expect(resent).toMatchObject({ activationEmail: 'Sent', resendCount: 1 });
    const rows = (await h.pg.query(`SELECT email_result, resend_count, superseded_at IS NOT NULL AS superseded FROM account_activation_links WHERE user_id = $1 ORDER BY created_at`, [r.userId])).rows;
    expect(rows).toEqual([{ email_result: 'Failed', resend_count: 0, superseded: true }, { email_result: 'Sent', resend_count: 1, superseded: false }]);

    const token = links.filter((l) => l.to === e).at(-1)!.token;
    await h.pg.query(`UPDATE account_activation_links SET created_at = now() - interval '4 days', expires_at = now() - interval '1 second' WHERE user_id = $1`, [r.userId]);
    await expectUseCaseError(activation.activateAccount({ token, newPassword: 'my own first passphrase' }), 'Forbidden', 'InvalidOrExpiredLink');
    expect((await h.pg.query(`SELECT status FROM users WHERE id = $1`, [r.userId])).rows[0].status).toBe('PendingActivation');
  });

  it('resend: Facility Admin only for people at their facility, only while Pending, never by a plain user', async () => {
    const fa = await h.fx.facilityAdmin();
    const r = await svc.createUserAccount(fa, { email: email(), displayName: 'Facility Hire' });
    const activation = h.get(ActivationService);
    await expectUseCaseError(activation.resendActivationLink(fa, { userId: r.userId }), 'Forbidden', 'UserNotAtYourFacility');
    await h.fx.affiliate(r.userId, fa.facilityId);
    expect((await activation.resendActivationLink(fa, { userId: r.userId })).resendCount).toBe(1);
    await expectUseCaseError(activation.resendActivationLink(await h.fx.plainUser(), { userId: r.userId }), 'Forbidden', 'WrongActor');
    const active = await h.fx.user();
    await expectUseCaseError(activation.resendActivationLink(await h.fx.central(), { userId: active }), 'Conflict', 'AccountNotPendingActivation');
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
      await h.get(OnboardingReviewService).reviewFacilityUserOnboardingRequest(reviewer, { requestId, decision, ...(decision === 'Rejected' ? { note: 'not now' } : {}) });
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
      await assign.assignUserAccess(admin, { reason: 'test reason', userId, facilityId: fa.facilityId, sourceRequestId: requestId, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role }] });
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
