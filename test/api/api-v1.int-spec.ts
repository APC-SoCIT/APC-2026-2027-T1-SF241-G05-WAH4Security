/**
 * HTTP API v1 end to end, against PostgreSQL 18: the real app with configureApp (prefix, CORS,
 * error shape, rate limits), real sign-in, and per area one allowed call and one refused call.
 * The use-case rules themselves are covered by the service-level tests; this checks the wiring.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import type { AuditRecord } from '../../src/common/audit/audit-record';
import { AUDIT_SINK } from '../../src/common/audit/audit.service';
import { issueServiceCredential } from '../../src/common/auth/service-credentials';
import { DATABASE } from '../../src/common/database/database';
import { newSessionToken } from '../../src/common/auth/session-token';
import { configureApp } from '../../src/common/http/configure-app';
import { envSchema } from '../../src/config/env.schema';
import { facilityForm, PASSWORD, startHarness, type Harness } from '../support/use-case-harness';

const VERCEL = 'https://apc-2026-2027-t1-sf241-g05-wah4secu.vercel.app';

describe('HTTP API v1 (e2e)', () => {
  let h: Harness;
  let app: INestApplication;
  let base: string;
  const audits: AuditRecord[] = [];
  let n = 0;

  type Init = { method?: string; token?: string; body?: unknown; headers?: Record<string, string> };
  const call = (path: string, init: Init = {}) =>
    fetch(`${base}/api/v1${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  const json = async (res: Response) => (await res.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  /** Signs a fixture user in through the API and returns the bearer token. */
  const signIn = async (userId: string) => {
    const email = `api${++n}@example.org`;
    await h.pg.query(`UPDATE users SET email = $2 WHERE id = $1`, [userId, email]);
    const res = await call('/auth/sessions', { body: { email, password: PASSWORD } });
    expect(res.status).toBe(201);
    return (await json(res)).token as string;
  };
  /** A portal session made directly, as one issued before the portal became administrators-only. */
  const oldPortalSession = async (userId: string) => {
    const { token, tokenHash } = newSessionToken();
    await h.pg.query(
      `INSERT INTO user_sessions (user_id, token_hash, idle_expires_at, absolute_expires_at) VALUES ($1, $2, now() + interval '30 minutes', now() + interval '8 hours')`,
      [userId, tokenHash],
    );
    return token;
  };
  let central: string;
  let facilityAdmin: string;
  let plain: string;
  let facilityId: string;
  let plainUserId: string;

  beforeAll(async () => {
    h = await startHarness();
    const env = envSchema.parse({ NODE_ENV: 'test', DATABASE_URL: 'postgres://unused@127.0.0.1/x', CORS_ORIGINS: `${VERCEL},http://localhost:5173` });
    // An HTTP app over the harness database, set up like main.ts, capturing every audit record.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot({ NODE_ENV: 'test', DATABASE_URL: h.url, AUDIT_RELAY_INTERVAL_MS: '0' })] })
      .overrideProvider(AUDIT_SINK)
      .useValue({ write: async (r: AuditRecord) => void audits.push(JSON.parse(JSON.stringify(r))) })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app, env);
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()).replace('[::1]', '127.0.0.1');

    const c = await h.fx.user();
    await h.fx.scope(c, 'Central');
    central = await signIn(c);
    facilityId = await h.fx.facility();
    await h.pg.query(`UPDATE facilities SET wah_group = 'WAH4C' WHERE id = $1`, [facilityId]);
    const fa = await h.fx.user();
    await h.fx.scope(fa, 'Facility', facilityId);
    facilityAdmin = await signIn(fa);
    plainUserId = await h.fx.user();
    plain = await oldPortalSession(plainUserId);
  });
  afterAll(async () => {
    await app?.close();
    await h?.close();
  });

  describe('sign-in, who-am-I, sign-out', () => {
    it('who-am-I answers for a live token; sign-out ends it; the next call is a clear 401', async () => {
      const u = await h.fx.user();
      await h.fx.scope(u, 'Central');
      const token = await signIn(u);
      const me = await call('/auth/me', { token });
      expect(me.status).toBe(200);
      expect(await json(me)).toMatchObject({ userId: u });
      expect((await call('/auth/sessions/current', { method: 'DELETE', token })).status).toBe(200);
      const after = await call('/auth/me', { token });
      expect(after.status).toBe(401);
      expect(await json(after)).toEqual({ error: 'Unauthenticated', reason: 'InvalidOrExpiredSession' });
    });

    it('a missing token is 401 MissingSessionToken; a wrong password is 401 InvalidCredentials, never echoing the body', async () => {
      expect(await json(await call('/auth/me'))).toEqual({ error: 'Unauthenticated', reason: 'MissingSessionToken' });
      const res = await call('/auth/sessions', { body: { email: 'nobody@example.org', password: 'secret-value-123' } });
      expect(res.status).toBe(401);
      const text = JSON.stringify(await json(res));
      expect(text).toBe('{"error":"InvalidCredentials"}');
    });

    it('password change runs for administrators and validates its input; others are 403 NoPortalAccess', async () => {
      expect(await json(await call('/auth/password', { method: 'PUT', token: plain, body: { nope: 1 } }))).toEqual({ error: 'Forbidden', reason: 'NoPortalAccess' });
      const res = await call('/auth/password', { method: 'PUT', token: central, body: { nope: 1 } });
      expect(res.status).toBe(400);
      expect(await json(res)).toMatchObject({ error: expect.any(String) });
    });
  });

  describe('error shape, CORS, rate limits', () => {
    it('unknown routes are a plain 404 with no framework details', async () => {
      const res = await call('/nope', { token: central });
      expect(res.status).toBe(404);
      expect(await json(res)).toEqual({ error: 'NotFound' });
      expect(res.headers.get('x-powered-by')).toBeNull();
    });

    it('allows the configured origins and no others', async () => {
      const pre = (origin: string) =>
        fetch(`${base}/api/v1/auth/me`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' } });
      expect((await pre(VERCEL)).headers.get('access-control-allow-origin')).toBe(VERCEL);
      expect((await pre('http://localhost:5173')).headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
      expect((await pre('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
    });

    it('limits account recovery per client and says when to retry', async () => {
      const statuses: number[] = [];
      let last: Response | undefined;
      for (let i = 0; i < 6; i++) {
        last = await call('/auth/recovery', { body: { email: `nobody${i}@example.org` } });
        statuses.push(last.status);
      }
      expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
      expect(statuses[5]).toBe(429);
      expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await json(last!)).toMatchObject({ error: 'TooManyRequests' });
    });
  });

  describe('per area: one allowed call, one refused call', () => {
    it('users', async () => {
      const ok = await call('/users?limit=5&offset=0', { token: central });
      expect(ok.status).toBe(200);
      expect(await json(ok)).toMatchObject({ total: expect.any(Number) });
      expect((await call('/users', { token: plain })).status).toBe(403);
      const status = await call(`/users/${plainUserId}/status`, { method: 'PATCH', token: plain, body: { status: 'Inactive', reason: 'x' } });
      expect(status.status).toBe(403);
      expect(await json(status)).toEqual({ error: 'Forbidden' });
    });

    it('facilities', async () => {
      const created = await call('/facilities', { token: central, body: { code: `APIF${process.pid % 1000}`, name: 'API Facility', facilityType: 'Rural Health Unit', ...facilityForm() } });
      expect(created.status).toBe(201);
      const { facilityId: newId } = await json(created);
      const one = await call(`/facilities/${newId}`, { token: central });
      expect(one.status).toBe(200);
      expect(await json(one)).toMatchObject({ id: newId, name: 'API Facility' });
      expect((await call('/facilities', { token: facilityAdmin, body: { code: 'NOPE1', name: 'X', ...facilityForm() } })).status).toBe(403);
      expect((await call(`/facilities/${newId}`, { method: 'PATCH', token: facilityAdmin, body: { name: 'Y' } })).status).toBe(403);
    });

    it('modules, module change requests and their review', async () => {
      const moduleId = await h.fx.module();
      await h.fx.moduleStatus(facilityId, moduleId, 'Enabled');
      const list = await call('/modules', { token: facilityAdmin });
      expect(list.status).toBe(200);
      expect((await json(list)).modules.find((m: { id: string }) => m.id === moduleId)).toMatchObject({ statusAtFacility: 'Enabled', facilityCounts: null });
      expect((await call(`/modules/${moduleId}/availability`, { method: 'PUT', token: facilityAdmin, body: { facilityId, status: 'Disabled', reason: 'x' } })).status).toBe(403);

      const req = await call('/requests/module-change', { token: facilityAdmin, body: { moduleId, requestedStatus: 'Disabled', reason: 'Not used here' } });
      expect(req.status).toBe(201);
      const { requestId } = await json(req);
      const queue = await json(await call('/requests?kind=ModuleChange&limit=50', { token: central }));
      expect(queue.requests.map((r: { id: string }) => r.id)).toContain(requestId);
      expect((await call(`/requests/module-change/${requestId}/review`, { token: facilityAdmin, body: { decision: 'Approved' } })).status).toBe(403);
      const review = await call(`/requests/module-change/${requestId}/review`, { token: central, body: { decision: 'Approved' } });
      expect(review.status).toBe(200);
      expect(await json(review)).toMatchObject({ requestId, status: 'Approved' });
    });

    it('roles and permissions', async () => {
      const ok = await call('/roles?includeInactive=false', { token: central });
      expect(ok.status).toBe(200);
      expect(await json(ok)).toMatchObject({ roles: expect.any(Array), permissions: expect.any(Array) });
      expect((await call('/access-model/changes', { token: facilityAdmin, body: { type: 'CreateRole', code: 'x_role', name: 'X' } })).status).toBe(403);
    });

    it('onboarding and access-change requests', async () => {
      expect((await call('/requests/onboarding', { token: central, body: { email: 'x@example.org', displayName: 'X' } })).status).toBe(403);
      const res = await call('/requests/onboarding', { token: facilityAdmin, body: { email: `new${process.pid}@example.org`, displayName: 'New Person', roleIds: [], permissionIds: [] } });
      expect(res.status).toBe(201);
      const { requestId } = await json(res);
      const cancel = await call(`/requests/onboarding/${requestId}/cancel`, { token: facilityAdmin, body: {} });
      expect(cancel.status).toBe(200);
      expect(await json(cancel)).toMatchObject({ requestId, status: 'Cancelled' });
      expect((await call(`/requests/access-change/${'0'.repeat(8)}-0000-7000-8000-${'0'.repeat(12)}/review`, { token: facilityAdmin, body: { decision: 'Approved' } })).status).toBe(403);
    });

    it('sessions', async () => {
      expect((await call('/sessions', { token: central })).status).toBe(200);
      expect((await call('/sessions', { token: plain })).status).toBe(403);
    });

    it('audit log and operational report (CSV download)', async () => {
      const audit = await call('/audit?limit=5&severity=high', { token: central });
      expect(audit.status).toBe(200);
      expect((await call('/audit', { token: plain })).status).toBe(403);
      const from = new Date(Date.now() - 86_400_000).toISOString();
      const to = new Date().toISOString();
      const csv = await call(`/reports/operational?from=${from}&to=${to}&format=csv`, { token: central });
      expect(csv.status).toBe(200);
      expect(csv.headers.get('content-type')).toMatch(/text\/csv/);
      expect(csv.headers.get('content-disposition')).toMatch(/attachment; filename="wahrden-operational-report-/);
      expect((await call(`/reports/operational?from=${from}&to=${to}`, { token: facilityAdmin })).status).toBe(403);
    });

    it('participating services list (Super Admin only)', async () => {
      expect((await call('/services', { token: central })).status).toBe(200);
      expect((await call('/services', { token: facilityAdmin })).status).toBe(403);
    });
  });

  describe('service-credential endpoints', () => {
    let basic: string;
    let serviceId: string;
    beforeAll(async () => {
      serviceId = await h.fx.service('WAH4H');
      const cred = await issueServiceCredential(app.get(DATABASE), 'WAH4H');
      basic = `Basic ${Buffer.from(`${cred.clientId}:${cred.secret}`).toString('base64')}`;
    });

    it('UC-AGA-07: no credentials or a user session is 401; valid credentials get only a decision', async () => {
      const body = { sessionToken: newSessionToken().token, facilityId, permission: 'wah4h.chart.read' };
      const none = await call('/authorize', { body });
      expect(none.status).toBe(401);
      expect(await json(none)).toEqual({ error: 'Unauthenticated', reason: 'MissingServiceCredentials' });
      const asUser = await call('/authorize', { token: central, body });
      expect(await json(asUser)).toEqual({ error: 'Unauthenticated', reason: 'UserSessionOnServiceEndpoint' });
      const wrong = await call('/authorize', { body, headers: { authorization: `Basic ${Buffer.from('wah4h-x:wrong').toString('base64')}` } });
      expect(wrong.status).toBe(401);
      const ok = await call('/authorize', { body, headers: { authorization: basic } });
      expect(ok.status).toBe(200);
      const decision = await json(ok);
      expect(Object.keys(decision).sort()).toEqual(['decision', 'decisionId']);
      expect(decision.decision).toBe('Denied');
    });

    it('the portal is for administrators only; a WAH app signs its users in with its own credentials (owner, 9 Dec 2026)', async () => {
      const u = await h.fx.user();
      const email = `staff${++n}@example.org`;
      await h.pg.query(`UPDATE users SET email = $2 WHERE id = $1`, [u, email]);
      const sessionsOf = async () => (await h.pg.query(`SELECT count(*)::int AS n FROM user_sessions WHERE user_id = $1`, [u])).rows[0].n;

      // Portal: right password, not an administrator -> 403, no session; a wrong password stays the generic 401.
      const portal = await call('/auth/sessions', { body: { email, password: PASSWORD } });
      expect(portal.status).toBe(403);
      expect(await json(portal)).toEqual({ error: 'NoPortalAccess' });
      expect((await call('/auth/sessions', { body: { email, password: 'not the password' } })).status).toBe(401);
      expect(await sessionsOf()).toBe(0);
      expect(audits.find((a) => a.target?.email === email && a.reason === 'NoPortalAccess')).toMatchObject({ use_case_code: 'UC-ASS-03', outcome: 'Denied' });
      expect((await h.pg.query(`SELECT failed_attempts FROM user_credentials WHERE user_id = $1`, [u])).rows[0].failed_attempts).toBe(1); // only the wrong password counted

      // App: naming an app is not enough; the app's own credentials are required, and must be that app's.
      expect(await json(await call('/auth/sessions', { body: { email, password: PASSWORD, service: 'WAH4H' } }))).toEqual({ error: 'Unauthenticated', reason: 'MissingServiceCredentials' });
      expect((await call('/auth/sessions', { body: { email, password: PASSWORD, service: 'WAH4C' }, headers: { authorization: basic } })).status).toBe(401);
      const app = await call('/auth/sessions', { body: { email, password: PASSWORD }, headers: { authorization: basic } });
      expect(app.status).toBe(201);
      const appToken = (await json(app)).token as string;
      expect((await h.pg.query(`SELECT service_id FROM user_sessions WHERE user_id = $1`, [u])).rows[0].service_id).toBe(serviceId);
      // The app session works for UC-AGA-07 (a decision comes back) and nowhere in the portal; it can sign out.
      const decision = await call('/authorize', { body: { sessionToken: appToken, facilityId, permission: 'wah4h.chart.read' }, headers: { authorization: basic } });
      expect(decision.status).toBe(200);
      expect((await call('/auth/me', { token: appToken })).status).toBe(403);
      expect((await call('/users', { token: appToken })).status).toBe(403);
      expect((await call('/auth/sessions/current', { method: 'DELETE', token: appToken })).status).toBe(200);

      // A session from before the rule stops working; an administrator who loses the scope is cut off at once.
      expect(await json(await call('/auth/me', { token: plain }))).toEqual({ error: 'Forbidden', reason: 'NoPortalAccess' });
      const admin = await h.fx.user();
      const scope = await h.fx.scope(admin, 'Central');
      const token = await signIn(admin);
      expect((await call('/auth/me', { token })).status).toBe(200);
      await h.pg.query(`UPDATE administrative_assignments SET revoked_at = now() WHERE id = $1`, [scope]);
      expect(await json(await call('/auth/me', { token }))).toEqual({ error: 'Forbidden', reason: 'NoPortalAccess' });
      expect((await call('/users', { token })).status).toBe(403);
    });

    it('service credentials are refused on portal endpoints', async () => {
      const res = await call('/users', { headers: { authorization: basic } });
      expect(res.status).toBe(401);
    });

    it('UC-IAL-03: the app updates its signed-in user\'s profile; a portal session token is refused', async () => {
      const { token, tokenHash } = newSessionToken();
      await h.pg.query(
        `INSERT INTO user_sessions (user_id, service_id, token_hash, idle_expires_at, absolute_expires_at)
         VALUES ($1, $2, $3, now() + interval '30 minutes', now() + interval '8 hours')`,
        [plainUserId, serviceId, tokenHash],
      );
      const ok = await call('/profile', { method: 'PATCH', body: { profession: 'Nurse' }, headers: { authorization: basic, 'x-user-session': token } });
      expect(ok.status).toBe(200);
      expect(await json(ok)).toMatchObject({ profession: 'Nurse' });
      const portal = await call('/profile', { method: 'PATCH', body: { profession: 'Nurse' }, headers: { authorization: basic, 'x-user-session': plain } });
      expect(portal.status).toBe(403);
      const noCreds = await call('/profile', { method: 'PATCH', token: plain, body: { profession: 'Nurse' } });
      expect(noCreds.status).toBe(401);
    });
  });
});
