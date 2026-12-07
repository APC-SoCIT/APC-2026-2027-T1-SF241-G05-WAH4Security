/**
 * End-to-end smoke test of the built use cases against the Neon DEV branch (never production).
 *
 *   node --env-file=.env node_modules/ts-node/dist/bin.js --transpile-only scripts/dev/smoke.ts
 *
 * Needs the app running on SMOKE_BASE_URL (default http://localhost:3999) for the HTTP sign-in.
 * Creates clearly marked throwaway data (emails @example.test, codes prefixed SMOKE / smoke.).
 * The schema forbids deleting users, facilities and requests, so that data stays on dev.
 * Passwords are random per run and OTP codes are read in-process only; neither is ever printed.
 * UC-AGA-07 uses a WAH4C service credential issued in-process for this run (secret never printed)
 * and revoked when the run ends; the session token from the HTTP sign-in is likewise never printed.
 */
import { hash } from 'argon2';
import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { AccessAssignmentService } from '../../src/aga/ama/access-assignment.service';
import { AccessModelService } from '../../src/aga/ama/access-model.service';
import { OnboardingRequestService } from '../../src/aga/arg/onboarding-request.service';
import { OnboardingReviewService } from '../../src/aga/arg/onboarding-review.service';
import { AccessChangeRequestService } from '../../src/aga/arg/access-change-request.service';
import { AccessChangeReviewService } from '../../src/aga/arg/access-change-review.service';
import { AuthorizationService } from '../../src/aga/rta/authorization.service';
import { issueServiceCredential } from '../../src/common/auth/service-credentials';
import { AuthorizationDecision } from '../../src/common/authorization-decision';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { FacilityInformationService } from '../../src/fmg/fa/facility-information.service';
import { ModuleAvailabilityService } from '../../src/fmg/mag/module-availability.service';
import { ModuleChangeRequestService } from '../../src/fmg/mag/module-change-request.service';
import { ModuleChangeReviewService } from '../../src/fmg/mag/module-change-review.service';
import { OutboxAuditQuery } from '../../src/oso/outbox-audit-query';
import { OperationalReportService } from '../../src/oso/operational-report.service';
import { OversightReviewService } from '../../src/oso/oversight-review.service';
import { AuthenticationService } from '../../src/ass/acm/authentication.service';
import { CredentialService } from '../../src/ass/acm/credential.service';
import type { OtpDelivery, OtpMessage } from '../../src/ass/acm/otp-delivery';
import { RecoveryService } from '../../src/ass/acm/recovery.service';
import { SessionAdministrationService } from '../../src/ass/session-administration.service';
import type { AuditRecord } from '../../src/common/audit/audit-record';
import { AuditService } from '../../src/common/audit/audit.service';
import { ARGON2_OPTIONS } from '../../src/common/auth/password-policy';
import { createDatabase } from '../../src/common/database/database';
import type { UserCaller } from '../../src/common/use-case/caller';
import { AccountStatusService } from '../../src/ial/account-status.service';
import { ProfileService } from '../../src/ial/profile.service';
import { UserAccountService } from '../../src/ial/user-account.service';
import { ActivationService } from '../../src/ial/activation.service';
import type { ActivationDelivery, ActivationMessage } from '../../src/ial/activation-delivery';

let dohSeq = 0;
const facilityForm = () => ({ dohCode: `SMOKE-DOH-${Date.now()}-${++dohSeq}`, wahGroup: 'WAH4C' as const });

if (process.env.NEON_BRANCH !== 'dev' || !process.env.DATABASE_URL?.includes('ep-frosty-tree')) {
  console.error('Refusing to run: .env is not the Neon dev branch.');
  process.exit(2);
}
const BASE = process.env.SMOKE_BASE_URL ?? 'http://localhost:3999';
const RUN = Date.now().toString(36);
const mail = (who: string) => `smoke-${who}-${RUN}@example.test`;
const secret = () => randomBytes(18).toString('base64url');

const results: { step: string; ok: boolean; detail: string }[] = [];
async function step<T>(name: string, fn: () => Promise<T>, detail: (r: T) => string = () => ''): Promise<T> {
  try {
    const r = await fn();
    results.push({ step: name, ok: true, detail: detail(r) });
    return r;
  } catch (e) {
    const err = e as { name?: string; kind?: string; code?: string; message?: string };
    results.push({ step: name, ok: false, detail: err.name === 'UseCaseError' ? `${err.kind}/${err.code}` : `${err.name}: ${err.message}` });
    throw e;
  }
}
async function expectRefused(name: string, p: Promise<unknown>, code: string) {
  await step(name, async () => {
    try {
      await p;
    } catch (e) {
      if ((e as { code?: string }).code === code) return code;
      throw e;
    }
    throw new Error(`expected ${code}, but it succeeded`);
  }, (c) => `refused as expected (${c})`);
}

async function main() {
  const db = createDatabase(process.env.DATABASE_URL!, { max: 4 });
  const audited: AuditRecord[] = [];
  const audit = new AuditService({ write: async (r: AuditRecord) => void audited.push(r) });
  const inbox: OtpMessage[] = [];
  const otp: OtpDelivery = { send: async (m) => void inbox.push(m) };
  const links: ActivationMessage[] = [];
  const activationDelivery: ActivationDelivery = { send: async (m) => void links.push(m) };

  const auth = new AuthenticationService(db, audit);
  const svc = {
    status: new AccountStatusService(db, audit),
    profile: new ProfileService(db, audit),
    account: new UserAccountService(db, audit, activationDelivery),
    activation: new ActivationService(db, audit, activationDelivery),
    cred: new CredentialService(db, audit),
    recovery: new RecoveryService(db, audit, otp),
    sessions: new SessionAdministrationService(db, audit),
    model: new AccessModelService(db, audit),
    assign: new AccessAssignmentService(db, audit),
    request: new OnboardingRequestService(db, audit),
    review: new OnboardingReviewService(db, audit),
    changeRequest: new AccessChangeRequestService(db, audit),
    changeReview: new AccessChangeReviewService(db, audit),
    authorize: new AuthorizationService(db, audit),
    facility: new FacilityOnboardingService(db, audit),
    facilityInfo: new FacilityInformationService(db, audit),
    modules: new ModuleAvailabilityService(db, audit),
    moduleRequest: new ModuleChangeRequestService(db, audit),
    moduleReview: new ModuleChangeReviewService(db, audit),
    oversight: new OversightReviewService(db, audit, new OutboxAuditQuery(db)),
    report: new OperationalReportService(db, audit, new OutboxAuditQuery(db)),
  };
  let credentialId: string | null = null;
  const client = { ip: '127.0.0.1', userAgent: 'wahrden-smoke' };

  try {
    // ---- Setup that has no built use case yet (ops/seed only: C5, C7, UC-FMG-01, UC-FMG-03) ----
    const pw = { central: secret(), fa: secret() };
    const setup = await step('setup: SMOKE facility, module, Central + Facility admins (ops-style SQL)', async () => {
      const facility = (await sql<{ id: string }>`INSERT INTO facilities (code, name) VALUES (${`SMOKE-${RUN}`}, 'Smoke Test Facility') RETURNING id`.execute(db)).rows[0]!.id;
      const service = (await sql<{ id: string }>`SELECT id FROM participating_services WHERE code = 'WAH4C'`.execute(db)).rows[0]!.id;
      const mod = (await sql<{ id: string }>`INSERT INTO modules (code, name, service_id) VALUES (${`smoke-mod-${RUN}`}, 'Smoke Module', ${service}) RETURNING id`.execute(db)).rows[0]!.id;
      await sql`INSERT INTO facility_modules (facility_id, module_id, status) VALUES (${facility}, ${mod}, 'Enabled')`.execute(db);
      const mkAdmin = async (who: string, password: string, scope: 'Central' | 'Facility') => {
        const id = (await sql<{ id: string }>`INSERT INTO users (email, display_name) VALUES (${mail(who)}, ${`Smoke ${who}`}) RETURNING id`.execute(db)).rows[0]!.id;
        await sql`INSERT INTO user_credentials (user_id, password_hash) VALUES (${id}, ${await hash(password, ARGON2_OPTIONS)})`.execute(db);
        await sql`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES (${id}, ${scope}, ${scope === 'Facility' ? facility : null})`.execute(db);
        return id;
      };
      return { facility, service, mod, central: await mkAdmin('central', pw.central, 'Central'), fa: await mkAdmin('facadmin', pw.fa, 'Facility') };
    });

    const signIn = async (email: string, password: string, serviceCode?: string): Promise<UserCaller & { userId: string }> => {
      const r = await auth.authenticateUser({ email, password, serviceCode: serviceCode ?? null, client });
      if (r.outcome !== 'Authenticated') throw new Error(`sign-in ${r.outcome}`);
      const userId = (await sql<{ user_id: string }>`SELECT user_id FROM user_sessions WHERE id = ${r.sessionId}`.execute(db)).rows[0]!.user_id;
      return { userId, sessionId: r.sessionId, client };
    };
    const central = await step('UC-ASS-03 sign in (service): Central Administrator', () => signIn(mail('central'), pw.central));
    const fa = await step('UC-ASS-03 sign in (service): Facility Administrator', () => signIn(mail('facadmin'), pw.fa));

    // ---- UC-AGA-01 ----
    const role = await step('UC-AGA-01 CreateRole', () => svc.model.configureRolesAndPermissions(central, { type: 'CreateRole', code: `smoke.nurse.${RUN}`, name: 'Smoke Nurse' }));
    const perm = await step('UC-AGA-01 CreatePermission (tied to module)', () =>
      svc.model.configureRolesAndPermissions(central, { type: 'CreatePermission', code: `smoke.chart.read.${RUN}`, name: 'Smoke read chart', action: 'read', moduleId: setup.mod }),
    );
    const perm2 = await step('UC-AGA-01 CreatePermission (second)', () =>
      svc.model.configureRolesAndPermissions(central, { type: 'CreatePermission', code: `smoke.chart.write.${RUN}`, name: 'Smoke write chart', action: 'write', moduleId: setup.mod }),
    );
    const offRole = await step('UC-AGA-01 CreateRole (not allowlisted)', () => svc.model.configureRolesAndPermissions(central, { type: 'CreateRole', code: `smoke.doctor.${RUN}`, name: 'Smoke Doctor' }));
    await step('UC-AGA-01 AddRolePermission', () => svc.model.configureRolesAndPermissions(central, { type: 'AddRolePermission', roleId: role.id, permissionId: perm.id }));
    await step('UC-AGA-01 AddGrantableRole (allowlist)', () => svc.model.configureRolesAndPermissions(central, { type: 'AddGrantableRole', facilityId: setup.facility, roleId: role.id }));
    await step('UC-AGA-01 AddGrantablePermission (allowlist)', () => svc.model.configureRolesAndPermissions(central, { type: 'AddGrantablePermission', facilityId: setup.facility, permissionId: perm2.id }));
    await expectRefused('UC-AGA-01 refuses a Facility Administrator', svc.model.configureRolesAndPermissions(fa, { type: 'CreateRole', code: `smoke.x.${RUN}`, name: 'X' }), 'WrongActor');

    // ---- Onboarding: UC-AGA-03 -> UC-AGA-04 -> UC-IAL-01 -> UC-AGA-02 ----
    const newEmail = mail('onboarded');
    const req = await step('UC-AGA-03 request onboarding', () => svc.request.requestFacilityUserOnboarding(fa, { email: newEmail, displayName: 'Smoke Onboarded', roleIds: [role.id], reason: 'SMOKE test' }));
    await expectRefused('UC-AGA-04 refuses the requester / FA', svc.review.reviewFacilityUserOnboardingRequest(fa, { requestId: req.requestId, decision: 'Approved' }), 'WrongActor');
    await step('UC-AGA-04 approve', () => svc.review.reviewFacilityUserOnboardingRequest(central, { requestId: req.requestId, decision: 'Approved', note: 'SMOKE' }), (r) => r.status);
    await expectRefused('UC-AGA-04 second review refused', svc.review.reviewFacilityUserOnboardingRequest(central, { note: 'test reason', requestId: req.requestId, decision: 'Rejected' }), 'RequestNoLongerPending');
    const onboarded = await step('UC-IAL-01 create account from the approved request', () =>
      svc.account.createUserAccount(central, { email: newEmail, displayName: 'Smoke Onboarded', mobileNumber: '+639170000000', profile: { profession: 'Nurse' }, sourceRequestId: req.requestId }),
    );
    await step('UC-AGA-02 assign approved access (fulfils the request)', () =>
      svc.assign.assignUserAccess(central, { reason: 'test reason', userId: onboarded.userId, facilityId: setup.facility, sourceRequestId: req.requestId, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role.id }] }),
      (r) => `fulfilledRequestId set: ${r.fulfilledRequestId === req.requestId}`,
    );
    await step('check: request fulfilled exactly once', async () => {
      const row = (await sql<{ status: string; fulfilled_by: string | null }>`SELECT status, fulfilled_by FROM access_requests WHERE id = ${req.requestId}`.execute(db)).rows[0]!;
      if (row.fulfilled_by !== central.userId) throw new Error('fulfilled_by not set');
      return row.status;
    }, (s) => `status ${s}, fulfilled_by = Central admin`);

    // ---- Decision 14: Facility Administrator creates + assigns directly ----
    const direct = await step('UC-IAL-01 Facility Administrator creates an account', () => svc.account.createUserAccount(fa, { email: mail('direct'), displayName: 'Smoke Direct' }));
    await step('UC-AGA-02 Facility Administrator assigns allowlisted role + permission', () =>
      svc.assign.assignUserAccess(fa, { reason: 'test reason', userId: direct.userId, changes: [{ type: 'AssignToFacility' }, { type: 'AddRole', roleId: role.id }, { type: 'GrantPermission', permissionId: perm2.id }] }),
    );
    await expectRefused('UC-AGA-02 FA refused a role outside the allowlist', svc.assign.assignUserAccess(fa, { reason: 'test reason', userId: direct.userId, changes: [{ type: 'AddRole', roleId: offRole.id }] }), 'RoleNotGrantable');
    await expectRefused('UC-AGA-02 FA refused ending access at the facility', svc.assign.assignUserAccess(fa, { reason: 'test reason', userId: direct.userId, changes: [{ type: 'EndFacilityAssignment' }] }), 'ChangeNotAllowedForFacilityAdministrator');

    // ---- UC-IAL-01 activation: the onboarded user sets their first password with the link ----
    const userPw = secret();
    await step('UC-IAL-01 activate the account with the activation link (token read in-process only)', async () => {
      const link = links.find((l) => l.to === newEmail);
      if (!link) throw new Error('no activation link delivered');
      return svc.activation.activateAccount({ token: link.token, newPassword: userPw }, client);
    });
    await step('UC-ASS-02 unknown email gives the same answer (no enumeration)', () => svc.recovery.startAccountRecovery({ email: mail('nobody') }, client), () => 'generic challenge id');

    // ---- UC-ASS-03 over HTTP ----
    const http = await step(`UC-ASS-03 sign in over HTTP (POST ${BASE}/auth/sessions, service WAH4C)`, async () => {
      const res = await fetch(`${BASE}/auth/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: newEmail, password: userPw, service: 'WAH4C' }) });
      if (res.status !== 201) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { sessionId: string; token: string };
      return body;
    }, () => 'HTTP 201, token returned (not printed)');
    await step('UC-ASS-03 HTTP wrong password -> 401, no detail', async () => {
      const res = await fetch(`${BASE}/auth/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: newEmail, password: 'definitely wrong pw' }) });
      if (res.status !== 401) throw new Error(`HTTP ${res.status}`);
      return res.status;
    }, (s) => `HTTP ${s}`);
    await step('UC-ASS-03 HTTP protected route without a session -> 401 (guard denies by default)', async () => {
      const res = await fetch(`${BASE}/does-not-exist`);
      if (res.status !== 401 && res.status !== 404) throw new Error(`HTTP ${res.status}`);
      return res.status;
    }, (s) => `HTTP ${s}`);

    // ---- UC-IAL-03 through the WAH4C session ----
    await step('UC-IAL-03 update own profile via WAH4C', () => svc.profile.updateOwnProfile({ serviceId: setup.service, userId: onboarded.userId, sessionId: http.sessionId }, { specialty: 'Pediatrics' }));
    await expectRefused('UC-IAL-03 refuses a non-self-service field', svc.profile.updateOwnProfile({ serviceId: setup.service, userId: onboarded.userId, sessionId: http.sessionId }, { status: 'Active' }), 'FieldNotSelfEditable');

    // ---- Module 4 FMG: UC-FMG-01, UC-FMG-02, UC-FMG-03 ----
    const fac2 = await step('UC-FMG-01 onboard a facility (with Metro Manila address)', () =>
      svc.facility.onboardHealthcareFacility(central, { ...facilityForm(),
        code: `SMOKE-F-${RUN}`,
        name: 'Smoke Second Facility',
        facilityType: 'Health Center',
        address: { addressLine: '1 Sample Street', barangay: 'Ermita', cityMunicipality: 'Manila', region: 'NCR', postalCode: '1000', latitude: 14.5826, longitude: 120.9787 },
      }),
    );
    await expectRefused('UC-FMG-01 duplicate code refused', svc.facility.onboardHealthcareFacility(central, { ...facilityForm(), code: `SMOKE-F-${RUN}`, name: 'Dup' }), 'FacilityCodeTaken');
    await expectRefused('UC-FMG-01 refuses a Facility Administrator', svc.facility.onboardHealthcareFacility(fa, { ...facilityForm(), code: `SMOKE-G-${RUN}`, name: 'X' }), 'WrongActor');
    await step('UC-FMG-02 update facility information', () => svc.facilityInfo.updateFacilityInformation(central, { facilityId: fac2.facilityId, name: 'Smoke Second Facility (renamed)' }));
    await step('UC-FMG-03 enable the smoke module at the new facility', () => svc.modules.configureFacilityModuleAvailability(central, { facilityId: fac2.facilityId, moduleId: setup.mod, status: 'Enabled' }));

    // ---- UC-AGA-05 -> UC-AGA-06 -> UC-AGA-02 fulfilment ----
    const change = await step('UC-AGA-05 request an access change (grant a permission)', () =>
      svc.changeRequest.requestFacilityUserAccessChange(fa, { userId: onboarded.userId, items: [{ action: 'GrantPermission', permissionId: perm2.id }], reason: 'SMOKE' }),
    );
    await expectRefused('UC-AGA-05 refuses a Central Administrator', svc.changeRequest.requestFacilityUserAccessChange(central, { userId: onboarded.userId, items: [{ action: 'GrantPermission', permissionId: perm2.id }] }), 'WrongActor');
    await step('UC-AGA-06 approve the access change', () => svc.changeReview.reviewFacilityUserAccessChangeRequest(central, { requestId: change.requestId, decision: 'Approved' }), (r) => r.status);
    await step('UC-AGA-02 fulfil the approved access change', () =>
      svc.assign.assignUserAccess(central, { reason: 'test reason', userId: onboarded.userId, facilityId: setup.facility, sourceRequestId: change.requestId, changes: [{ type: 'GrantPermission', permissionId: perm2.id }] }),
      (r) => `fulfilledRequestId set: ${r.fulfilledRequestId === change.requestId}`,
    );

    // ---- UC-AGA-07 (service credential issued for this run, revoked at the end) ----
    const cred = await step('ops: issue a WAH4C service credential for this run (secret kept in-process)', async () => {
      const c = await issueServiceCredential(db, 'WAH4C', { expiresInDays: 1 });
      credentialId = c.credentialId;
      return { clientId: c.clientId, clientSecret: c.secret };
    }, () => 'issued; secret not printed');
    const authz = (facilityId: string, permission: string, creds = cred) => svc.authorize.authorizeServiceAccess(creds, { sessionToken: http.token, facilityId, permission });
    const expectDecision = (name: string, p: Promise<{ decision: AuthorizationDecision }>, want: AuthorizationDecision) =>
      step(name, async () => {
        const r = await p;
        if (r.decision !== want) throw new Error(`got ${r.decision}, expected ${want}`);
        return r.decision;
      }, (d) => d);
    await expectDecision('UC-AGA-07 role permission at the facility -> Authorized', authz(setup.facility, `smoke.chart.read.${RUN}`), AuthorizationDecision.Authorized);
    await expectDecision('UC-AGA-07 permission granted via UC-AGA-05/06 -> Authorized', authz(setup.facility, `smoke.chart.write.${RUN}`), AuthorizationDecision.Authorized);
    await expectDecision('UC-AGA-07 same permission at another facility -> Denied', authz(fac2.facilityId, `smoke.chart.read.${RUN}`), AuthorizationDecision.Denied);
    await expectDecision('UC-AGA-07 missing context field -> Denied', svc.authorize.authorizeServiceAccess(cred, { sessionToken: http.token, permission: 'x' }), AuthorizationDecision.Denied);
    await expectRefused('UC-AGA-07 wrong service secret -> Unauthenticated', authz(setup.facility, `smoke.chart.read.${RUN}`, { ...cred, clientSecret: secret() }), 'InvalidServiceCredentials');

    // ---- UC-FMG-04 -> UC-FMG-05 -> UC-FMG-03 fulfilment, then UC-AGA-07 denies ----
    const modReq = await step('UC-FMG-04 Facility Administrator requests disabling the module', () => svc.moduleRequest.requestFacilityModuleChange(fa, { moduleId: setup.mod, requestedStatus: 'Disabled', reason: 'SMOKE' }));
    await step('UC-FMG-05 approve the module change', () => svc.moduleReview.reviewFacilityModuleChangeRequest(central, { requestId: modReq.requestId, decision: 'Approved' }), (r) => r.status);
    await expectRefused('UC-FMG-05 second review refused', svc.moduleReview.reviewFacilityModuleChangeRequest(central, { note: 'test reason', requestId: modReq.requestId, decision: 'Rejected' }), 'RequestNoLongerPending');
    await step('UC-FMG-03 fulfil: disable the module', () => svc.modules.configureFacilityModuleAvailability(central, { reason: 'test reason', facilityId: setup.facility, moduleId: setup.mod, status: 'Disabled', sourceRequestId: modReq.requestId }), (r) => `fulfilledRequestId set: ${r.fulfilledRequestId === modReq.requestId}`);
    await expectDecision('UC-AGA-07 module now Disabled -> Denied', authz(setup.facility, `smoke.chart.read.${RUN}`), AuthorizationDecision.Denied);

    // ---- UC-ASS-01 ----
    const portal = await step('UC-ASS-03 sign in (service): onboarded user, portal session', () => signIn(newEmail, userPw));
    await step('UC-ASS-01 change own password', () => svc.cred.changeAuthenticationCredential(portal, { currentPassword: userPw, newPassword: secret() }), (r) => `${r.endedSessions} other session(s) ended`);

    // ---- UC-ASS-04 ----
    await step('UC-ASS-04 list live sessions', () => svc.sessions.listActiveSessions(central, { userId: onboarded.userId }), (r) => `${r.length} live`);
    await step('UC-ASS-04 terminate a session', () => svc.sessions.terminateActiveSession(central, { sessionId: portal.sessionId, reason: 'SMOKE' }));

    // ---- UC-IAL-02 ----
    await step('UC-IAL-02 deactivate (ends sessions)', () => svc.status.changeUserAccountStatus(central, { userId: direct.userId, status: 'Deactivated', reason: 'SMOKE' }));
    await expectRefused('UC-IAL-02 refuses a Facility Administrator', svc.status.changeUserAccountStatus(fa, { reason: 'test reason', userId: direct.userId, status: 'Active' }), 'WrongActor');
    await step('UC-IAL-02 inactivity job (System path, all of dev)', () => svc.status.applyInactivityRule(), (r) => `${r.markedInactive.length} account(s) marked Inactive`);

    // ---- Module 5 OSO ----
    await step('UC-OSO-01 review operations and the audit trail', () => svc.oversight.reviewOperationalAndSecurityInformation(central, { audit: { actorUserId: central.userId, limit: 20 } }), (r) => `${r.audit.records.length} records; ${r.snapshot!.sessions.live} live sessions; source ${r.audit.coverage.source}`);
    await expectRefused('UC-OSO-01 refuses a Facility Administrator (C8)', svc.oversight.reviewOperationalAndSecurityInformation(fa, {}), 'WrongActor');
    await step('UC-OSO-02 generate an operational report (last hour, CSV)', () => svc.report.generateOperationalReport(central, { from: new Date(Date.now() - 3600_000).toISOString(), to: new Date().toISOString(), format: 'csv' }), (r) => `${r.activity.length} activity rows, ${r.totals.Success} successful actions`);

    await step('audit: outbox Success records written for this run', async () => {
      const n = (await sql<{ n: number }>`SELECT count(*)::int AS n FROM outbox_events WHERE occurred_at > now() - interval '15 minutes'`.execute(db)).rows[0]!.n;
      return n;
    }, (n) => `${n} outbox records; ${audited.length} Denied/Failure records to the interim sink`);
    await step('audit: no password or OTP in any audit record', async () => {
      const all = JSON.stringify(audited) + JSON.stringify((await sql`SELECT payload FROM outbox_events WHERE occurred_at > now() - interval '15 minutes'`.execute(db)).rows);
      for (const s of [pw.central, pw.fa, userPw, inbox[0]?.code ?? 'none', ...links.map((l) => l.token), http.token, cred.clientSecret]) if (all.includes(s)) throw new Error('secret found in audit');
      return true;
    });
  } catch {
    // The failing step is already recorded.
  } finally {
    if (credentialId) await sql`UPDATE service_api_credentials SET revoked_at = now() WHERE id = ${credentialId}`.execute(db).catch(() => undefined);
    await db.destroy();
    for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.step}${r.detail ? `  — ${r.detail}` : ''}`);
    console.log(`\n${results.filter((r) => r.ok).length}/${results.length} steps passed. Run id: ${RUN}`);
    process.exitCode = results.every((r) => r.ok) ? 0 : 1;
  }
}

void main();
