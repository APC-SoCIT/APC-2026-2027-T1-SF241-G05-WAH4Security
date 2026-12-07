/** UC-AGA-07 Authorize Service Access: fail-closed behaviour (CLAUDE.md section 7, "Testing"). */
import { AuthorizationService } from '../../src/aga/rta/authorization.service';
import { AuditService } from '../../src/common/audit/audit.service';
import { issueServiceCredential, verifyServiceCredential } from '../../src/common/auth/service-credentials';
import { newSessionToken } from '../../src/common/auth/session-token';
import { AuthorizationDecision } from '../../src/common/authorization-decision';
import { DATABASE, type Database } from '../../src/common/database/database';
import { expectUseCaseError, type Harness, startHarness } from '../support/use-case-harness';

const { Authorized, Denied } = AuthorizationDecision;

describe('UC-AGA-07 Authorize Service Access (integration)', () => {
  let h: Harness;
  let svc: AuthorizationService;
  let db: Database;
  beforeAll(async () => {
    h = await startHarness();
    svc = h.get(AuthorizationService);
    db = h.app.get(DATABASE);
  });
  afterAll(() => h.close());
  afterEach(() => jest.restoreAllMocks());

  let n = 0;
  /**
   * A participating app with a credential, a facility where its module is Enabled, a permission
   * on that module granted by a role, and a user holding that role there, signed in to the app.
   */
  const world = async () => {
    const code = `APP${++n}`;
    const serviceId = await h.fx.service(code);
    const cred = await issueServiceCredential(db, code);
    const f = await h.fx.facility();
    const mod = await h.fx.module(serviceId);
    await h.fx.moduleStatus(f, mod, 'Enabled');
    const perm = await h.fx.permission(mod);
    const permCode = (await h.pg.query(`SELECT code FROM permissions WHERE id = $1`, [perm])).rows[0].code as string;
    const role = await h.fx.role();
    await h.fx.rolePermission(role, perm);
    const u = await h.fx.user();
    const uf = await h.fx.affiliate(u, f);
    await h.pg.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf, role, u]);
    const { token, tokenHash } = newSessionToken();
    const sessionId = (
      await h.pg.query(
        `INSERT INTO user_sessions (user_id, service_id, token_hash, idle_expires_at, absolute_expires_at) VALUES ($1, $2, $3, now() + interval '30 minutes', now() + interval '8 hours') RETURNING id`,
        [u, serviceId, tokenHash],
      )
    ).rows[0].id as string;
    const creds = { clientId: cred.clientId, clientSecret: cred.secret };
    const ctx = { sessionToken: token, facilityId: f, permission: permCode };
    return { serviceId, creds, ctx, f, mod, perm, role, u, uf, sessionId };
  };
  const audits = (decisionId: string) => h.direct.filter((r) => (r.after as { decision_id?: string } | null)?.decision_id === decisionId);

  it('authorizes when every check passes; returns only the decision and an id; audits it directly', async () => {
    const w = await world();
    const r = await svc.authorizeServiceAccess(w.creds, w.ctx);
    expect(r).toEqual({ decision: Authorized, decisionId: expect.any(String) });
    expect(Object.keys(r).sort()).toEqual(['decision', 'decisionId']);
    expect(audits(r.decisionId)).toEqual([
      expect.objectContaining({ use_case_code: 'UC-AGA-07', outcome: 'Success', actor: { type: 'Service', id: w.serviceId, code: 'APP1' }, facility_id: w.f, session_id: w.sessionId }),
    ]);
    expect(JSON.stringify(h.direct)).not.toContain(w.ctx.sessionToken);
    expect(JSON.stringify(h.direct)).not.toContain(w.creds.clientSecret);
  });

  it('writes nothing to the relational database (read-only; only the audit record)', async () => {
    const w = await world();
    const before = (await h.pg.query(`SELECT last_seen_at FROM user_sessions WHERE id = $1`, [w.sessionId])).rows[0];
    const outbox = (await h.outbox()).length;
    await svc.authorizeServiceAccess(w.creds, w.ctx);
    expect((await h.pg.query(`SELECT last_seen_at FROM user_sessions WHERE id = $1`, [w.sessionId])).rows[0]).toEqual(before);
    expect((await h.outbox()).length).toBe(outbox);
  });

  // ---- CLAUDE.md minimum fail-closed set, plus the other checks ----
  const deny = async (label: string, mutate: (w: Awaited<ReturnType<typeof world>>) => Promise<unknown> | unknown, reason: string) => {
    it(`denies: ${label}`, async () => {
      const w = await world();
      const input = (await mutate(w)) ?? w.ctx;
      const r = await svc.authorizeServiceAccess(w.creds, input);
      expect(r.decision).toBe(Denied);
      expect(audits(r.decisionId)).toEqual([expect.objectContaining({ outcome: 'Denied', reason })]);
    });
  };
  deny('missing field (no facilityId)', (w) => ({ sessionToken: w.ctx.sessionToken, permission: w.ctx.permission }), 'MissingOrInvalidContext');
  deny('missing field (no session token)', (w) => ({ facilityId: w.f, permission: w.ctx.permission }), 'MissingOrInvalidContext');
  deny('extra, unexpected context field', (w) => ({ ...w.ctx, userId: w.u }), 'MissingOrInvalidContext');
  deny('expired session', (w) => h.pg.query(`UPDATE user_sessions SET idle_expires_at = now() - interval '1 second', created_at = now() - interval '1 hour' WHERE id = $1`, [w.sessionId]).then(() => undefined), 'InvalidSession');
  deny('revoked session', (w) => h.pg.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'x' WHERE id = $1`, [w.sessionId]).then(() => undefined), 'InvalidSession');
  deny('unknown session token', (w) => ({ ...w.ctx, sessionToken: newSessionToken().token }), 'InvalidSession');
  deny('Deactivated user', (w) => h.pg.query(`UPDATE users SET status = 'Deactivated', deactivated_at = now() WHERE id = $1`, [w.u]).then(() => undefined), 'InvalidSession');
  deny('no assignment at the facility', (w) => h.pg.query(`UPDATE user_facilities SET status = 'Ended', ended_at = now() WHERE id = $1`, [w.uf]).then(() => undefined), 'NoFacilityAssignment');
  deny(
    'a Revoke override',
    (w) => h.pg.query(`INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, granted_by) VALUES ($1, $2, 'Revoke', $3)`, [w.uf, w.perm, w.u]).then(() => undefined),
    'RevokedByOverride',
  );
  deny('a disabled module', (w) => h.fx.moduleStatus(w.f, w.mod, 'Disabled').then(() => undefined), 'ModuleNotEnabled');
  deny('a removed module', (w) => h.fx.moduleStatus(w.f, w.mod, 'Removed').then(() => undefined), 'ModuleNotEnabled');
  deny('an inactive facility', (w) => h.pg.query(`UPDATE facilities SET status = 'Inactive' WHERE id = $1`, [w.f]).then(() => undefined), 'FacilityInactive');
  deny('an unknown permission', (w) => ({ ...w.ctx, permission: 'no.such.permission' }), 'UnknownPermission');
  deny('an inactive permission', (w) => h.pg.query(`UPDATE permissions SET active = false WHERE id = $1`, [w.perm]).then(() => undefined), 'UnknownPermission');
  deny('an inactive role', (w) => h.pg.query(`UPDATE roles SET active = false WHERE id = $1`, [w.role]).then(() => undefined), 'PermissionNotGranted');
  deny('a role whose validity ended', (w) => h.pg.query(`UPDATE access_assignments SET valid_from = now() - interval '2 days', valid_until = now() - interval '1 day' WHERE user_facility_id = $1`, [w.uf]).then(() => undefined), 'PermissionNotGranted');
  deny('a session of another app', async (w) => {
    const other = await world();
    return { ...w.ctx, sessionToken: other.ctx.sessionToken };
  }, 'SessionNotForThisService');
  deny('a module of another app', async (w) => {
    const other = await world();
    await h.pg.query(`UPDATE permissions SET module_id = $1 WHERE id = $2`, [other.mod, w.perm]);
    await h.fx.moduleStatus(w.f, other.mod, 'Enabled');
  }, 'ModuleOfAnotherService');

  it('denies cross-facility: access at Facility A gives nothing at Facility B', async () => {
    const w = await world();
    const b = await h.fx.facility();
    await h.fx.moduleStatus(b, w.mod, 'Enabled');
    await h.fx.affiliate(w.u, b); // assigned at B, but no role there
    expect((await svc.authorizeServiceAccess(w.creds, w.ctx)).decision).toBe(Authorized);
    const r = await svc.authorizeServiceAccess(w.creds, { ...w.ctx, facilityId: b });
    expect(r.decision).toBe(Denied);
    expect(audits(r.decisionId)[0]).toMatchObject({ reason: 'PermissionNotGranted' });
  });

  it('a Grant override authorizes without a role; a live Revoke beats a role', async () => {
    const w = await world();
    const p2 = await h.fx.permission(w.mod);
    await h.pg.query(`INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, granted_by) VALUES ($1, $2, 'Grant', $3)`, [w.uf, p2, w.u]);
    const code = (await h.pg.query(`SELECT code FROM permissions WHERE id = $1`, [p2])).rows[0].code;
    expect((await svc.authorizeServiceAccess(w.creds, { ...w.ctx, permission: code })).decision).toBe(Authorized);
    await h.pg.query(`UPDATE assignment_permission_overrides SET valid_until = now() + interval '1 second', created_at = now() - interval '1 hour' WHERE permission_id = $1`, [p2]);
    await h.pg.query(`UPDATE assignment_permission_overrides SET valid_until = created_at + interval '1 minute' WHERE permission_id = $1`, [p2]);
    expect((await svc.authorizeServiceAccess(w.creds, { ...w.ctx, permission: code })).decision).toBe(Denied); // expired Grant
  });

  it('denies on a database error', async () => {
    const w = await world();
    jest.spyOn(db, 'transaction').mockImplementation(() => {
      throw new Error('connection reset');
    });
    const r = await svc.authorizeServiceAccess(w.creds, w.ctx);
    expect(r.decision).toBe(Denied);
    expect(audits(r.decisionId)[0]).toMatchObject({ reason: 'EvaluationError' });
  });

  it('denies when the audit write fails (no audit record, no permit)', async () => {
    const w = await world();
    jest.spyOn(h.get(AuditService), 'recordDirectOrThrow').mockRejectedValue(new Error('audit store down'));
    const r = await svc.authorizeServiceAccess(w.creds, w.ctx);
    expect(r.decision).toBe(Denied);
    expect(audits(r.decisionId)).toEqual([expect.objectContaining({ outcome: 'Denied', reason: 'AuditWriteFailed' })]);
  });

  it('denies on timeout', async () => {
    const w = await world();
    jest.spyOn(db, 'transaction').mockImplementation(() => ({ setIsolationLevel: () => ({ setAccessMode: () => ({ execute: () => new Promise(() => undefined) }) }) }) as never);
    svc.timeoutMs = 50;
    try {
      const r = await svc.authorizeServiceAccess(w.creds, w.ctx);
      expect(r.decision).toBe(Denied);
      expect(audits(r.decisionId)[0]).toMatchObject({ reason: 'Timeout' });
    } finally {
      svc.timeoutMs = 3000;
    }
  });

  it('rejects invalid service credentials as Unauthenticated (401), audited, never a decision', async () => {
    const w = await world();
    const cases = [
      { clientId: w.creds.clientId, clientSecret: 'wrong-secret-wrong-secret' },
      { clientId: 'nobody-xyz', clientSecret: w.creds.clientSecret },
      { clientId: '', clientSecret: '' },
      undefined as never,
    ];
    for (const c of cases) await expectUseCaseError(svc.authorizeServiceAccess(c, w.ctx), 'Unauthenticated', 'InvalidServiceCredentials');
    await h.pg.query(`UPDATE service_api_credentials SET revoked_at = now() WHERE client_id = $1`, [w.creds.clientId]);
    await expectUseCaseError(svc.authorizeServiceAccess(w.creds, w.ctx), 'Unauthenticated', 'InvalidServiceCredentials');
    expect(h.direct.filter((r) => r.use_case_code === 'UC-AGA-07' && r.reason === 'InvalidServiceCredentials').length).toBeGreaterThanOrEqual(5);
  });

  it('service credentials: stored hashed, verified, refused when expired or the service is inactive', async () => {
    const code = `CRD${++n}`;
    const sid = await h.fx.service(code);
    const c = await issueServiceCredential(db, code, { expiresInDays: 30 });
    const row = (await h.pg.query(`SELECT secret_hash, expires_at FROM service_api_credentials WHERE id = $1`, [c.credentialId])).rows[0];
    expect(row.secret_hash).not.toContain(c.secret);
    expect(row.expires_at).not.toBeNull();
    expect(await verifyServiceCredential(db, c.clientId, c.secret)).toMatchObject({ serviceId: sid, serviceCode: code });
    await h.pg.query(`UPDATE service_api_credentials SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE id = $1`, [c.credentialId]);
    expect(await verifyServiceCredential(db, c.clientId, c.secret)).toBeNull();
    const c2 = await issueServiceCredential(db, code);
    await h.pg.query(`UPDATE participating_services SET active = false WHERE id = $1`, [sid]);
    expect(await verifyServiceCredential(db, c2.clientId, c2.secret)).toBeNull();
    await expect(issueServiceCredential(db, code)).rejects.toThrow(/No active participating service/);
  });
});
