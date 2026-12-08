/**
 * UC-ASS-03 Authenticate User, end to end over HTTP against PostgreSQL 18 with the real schema.
 * The direct audit sink is replaced by an in-memory one so Denied/Failure records can be asserted.
 */
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from 'argon2';
import { Client } from 'pg';
import { AppModule } from '../../src/app.module';
import type { AuditRecord } from '../../src/common/audit/audit-record';
import { AUDIT_SINK, AuditService } from '../../src/common/audit/audit.service';
import { hashSessionToken } from '../../src/common/auth/session-token';
import { issueServiceCredential } from '../../src/common/auth/service-credentials';
import { DATABASE } from '../../src/common/database/database';
import { createTestDatabase } from '../support/databases';
import { migrate } from '../support/migrations';

const PASSWORD = 'correct horse battery staple';

describe('UC-ASS-03 Authenticate User (integration)', () => {
  let tdb: Awaited<ReturnType<typeof createTestDatabase>>;
  let pg: Client;
  let app: INestApplication;
  let base: string;
  const audits: AuditRecord[] = [];
  let failOutbox = false;
  let n = 0;

  const signIn = (body: Record<string, unknown>, headers: Record<string, string> = {}) =>
    fetch(`${base}/auth/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  /** Portal sign-in is for administrators only (owner, 9 Dec 2026), so test users are Central admins unless `admin` is false. */
  const newUser = async (status: 'Active' | 'Inactive' | 'Deactivated' = 'Active', admin = true) => {
    const email = `user${++n}@example.org`;
    const r = await pg.query<{ id: string }>(
      `INSERT INTO users (email, display_name, status, deactivated_at)
       VALUES ($1, 'Test User', $2::account_status, CASE WHEN $2::account_status = 'Deactivated' THEN now() END) RETURNING id`,
      [email, status],
    );
    await pg.query(`INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)`, [r.rows[0]!.id, await hash(PASSWORD, { type: 2 })]);
    if (admin) await pg.query(`INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Central')`, [r.rows[0]!.id]);
    return { id: r.rows[0]!.id, email };
  };
  const creds = async (userId: string) =>
    (await pg.query<{ failed_attempts: number; locked_until: Date | null }>(`SELECT failed_attempts, locked_until FROM user_credentials WHERE user_id = $1`, [userId])).rows[0]!;
  const sessions = async (userId: string) =>
    (await pg.query<{ id: string; token_hash: string; service_id: string | null; revoked_at: Date | null; revoke_reason: string | null }>(
      `SELECT id, token_hash, service_id, revoked_at, revoke_reason FROM user_sessions WHERE user_id = $1 ORDER BY created_at, id`,
      [userId],
    )).rows;
  const outbox = async (userId: string) =>
    (await pg.query<{ payload: AuditRecord }>(`SELECT payload FROM outbox_events WHERE aggregate_id = $1 ORDER BY id`, [userId])).rows.map((r) => r.payload);
  const auditsFor = (email: string) => audits.filter((a) => a.target?.email === email);
  /** HTTP Basic credentials of the WAH4C app, which an app sign-in needs. */
  let clinic: Record<string, string>;

  beforeAll(async () => {
    tdb = await createTestDatabase();
    await migrate(tdb.url, 'up');
    pg = new Client({ connectionString: tdb.url });
    await pg.connect();
    await pg.query(`INSERT INTO participating_services (code, name) VALUES ('WAH4C', 'WAH4Clinic'), ('WAH4H', 'WAH4H')`);

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot({ NODE_ENV: 'test', DATABASE_URL: tdb.url, AUDIT_RELAY_INTERVAL_MS: '0', RATE_LIMIT_ENABLED: '0' })],
    })
      .overrideProvider(AUDIT_SINK)
      .useValue({ write: async (r: AuditRecord) => void audits.push(JSON.parse(JSON.stringify(r))) })
      .compile();
    const cred = await issueServiceCredential(moduleRef.get(DATABASE), 'WAH4C');
    clinic = { authorization: `Basic ${Buffer.from(`${cred.clientId}:${cred.secret}`).toString('base64')}` };
    const audit = moduleRef.get(AuditService);
    const original = audit.recordInTransaction.bind(audit);
    jest.spyOn(audit, 'recordInTransaction').mockImplementation(async (tx, rec) => {
      if (failOutbox) throw new Error('simulated persistence failure');
      return original(tx, rec);
    });
    app = moduleRef.createNestApplication({ logger: false });
    // One trusted proxy in front (as configureApp sets from TRUST_PROXY_HOPS), so X-Forwarded-For counts.
    (app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }).set('trust proxy', 1);
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await pg.end();
    await tdb.drop();
  });

  it('signs in: returns a token once, stores only its hash, resets counters, audits Success via the outbox', async () => {
    const u = await newUser();
    await pg.query(`UPDATE user_credentials SET failed_attempts = 3 WHERE user_id = $1`, [u.id]);

    const res = await signIn({ email: u.email.toUpperCase(), password: PASSWORD }, { 'x-forwarded-for': '203.0.113.7', 'user-agent': 'jest' });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { token: string; sessionId: string; idleExpiresAt: string; absoluteExpiresAt: string };
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const [s] = await sessions(u.id);
    expect(s!.id).toBe(body.sessionId);
    expect(s!.token_hash).toBe(hashSessionToken(body.token));
    expect(s!.service_id).toBeNull(); // the portal

    expect(await creds(u.id)).toEqual({ failed_attempts: 0, locked_until: null });
    const lastLogin = await pg.query(`SELECT last_login_at FROM users WHERE id = $1`, [u.id]);
    expect(lastLogin.rows[0].last_login_at).not.toBeNull();

    const [rec] = await outbox(u.id);
    expect(rec).toMatchObject({ use_case_code: 'UC-ASS-03', outcome: 'Success', session_id: body.sessionId, client: { ip: '203.0.113.7', user_agent: 'jest' } });
    const everything = JSON.stringify([rec, auditsFor(u.email)]);
    expect(everything).not.toContain(body.token);
    expect(everything).not.toContain(s!.token_hash);
    expect(everything).not.toContain(PASSWORD);

    const ttl = (Date.parse(body.absoluteExpiresAt) - Date.now()) / 3_600_000;
    expect(ttl).toBeGreaterThan(7.9);
    expect(ttl).toBeLessThanOrEqual(8);
  });

  it('gives the same 401 for an unknown email and a wrong password (no user enumeration)', async () => {
    const u = await newUser();
    const unknown = await signIn({ email: 'nobody@example.org', password: PASSWORD });
    const wrong = await signIn({ email: u.email, password: 'wrong password' });
    expect([unknown.status, wrong.status]).toEqual([401, 401]);
    expect(await unknown.json()).toEqual(await wrong.json());

    expect(auditsFor('nobody@example.org')).toEqual([expect.objectContaining({ outcome: 'Denied', reason: 'UnknownEmail' })]);
    expect(auditsFor(u.email)).toEqual([expect.objectContaining({ outcome: 'Denied', reason: 'WrongPassword', actor: { type: 'User', id: u.id } })]);
    expect(await sessions(u.id)).toEqual([]);
  });

  it('spends comparable time on unknown emails and wrong passwords (argon2 runs either way)', async () => {
    const u = await newUser();
    const time = async (email: string) => {
      const t = process.hrtime.bigint();
      await signIn({ email, password: 'wrong password' });
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    await time('warmup@example.org');
    const unknown = await time('ghost@example.org');
    const wrong = await time(u.email);
    expect(unknown).toBeGreaterThan(wrong * 0.4);
  });

  it('locks for 1 minute on the 3rd consecutive failure, refuses even the right password, then clears automatically', async () => {
    const u = await newUser();
    for (let i = 1; i <= 2; i++) {
      expect((await signIn({ email: u.email, password: `wrong ${i}` })).status).toBe(401);
      expect((await creds(u.id)).failed_attempts).toBe(i);
    }
    const third = await signIn({ email: u.email, password: 'wrong 3' });
    expect(third.status).toBe(423);
    expect(third.headers.get('retry-after')).toBe('60');
    expect(await third.json()).toEqual({ error: 'AccountLocked', retryAfterSeconds: 60 });
    const c = await creds(u.id);
    expect(c.failed_attempts).toBe(2); // one short of the limit: the next wrong password locks again
    expect((c.locked_until!.getTime() - Date.now()) / 1000).toBeGreaterThan(55);

    const whileLocked = await signIn({ email: u.email, password: PASSWORD });
    expect(whileLocked.status).toBe(423);
    expect(Number(whileLocked.headers.get('retry-after'))).toBeGreaterThan(50);
    expect(await sessions(u.id)).toEqual([]);
    expect(auditsFor(u.email).map((a) => a.reason)).toEqual(['WrongPassword', 'WrongPassword', 'WrongPasswordLockedOut', 'AccountLocked']);

    await pg.query(`UPDATE user_credentials SET locked_until = now() - interval '1 second' WHERE user_id = $1`, [u.id]);
    expect((await signIn({ email: u.email, password: PASSWORD })).status).toBe(201);
    expect(await creds(u.id)).toEqual({ failed_attempts: 0, locked_until: null });
    expect((await pg.query(`SELECT lockout_count FROM user_credentials WHERE user_id = $1`, [u.id])).rows[0].lockout_count).toBe(0);
  });

  it('doubles the lock for each further wrong password after a lock ends (1, 2, 4 minutes)', async () => {
    const u = await newUser();
    for (let i = 1; i <= 3; i++) await signIn({ email: u.email, password: `wrong ${i}` });
    const expire = () => pg.query(`UPDATE user_credentials SET locked_until = now() - interval '1 second' WHERE user_id = $1`, [u.id]);
    await expire();
    const second = await signIn({ email: u.email, password: 'wrong again' });
    expect(second.status).toBe(423);
    expect(second.headers.get('retry-after')).toBe('120');
    await expire();
    const third = await signIn({ email: u.email, password: 'and again' });
    expect(third.headers.get('retry-after')).toBe('240');
    expect((await pg.query(`SELECT lockout_count FROM user_credentials WHERE user_id = $1`, [u.id])).rows[0].lockout_count).toBe(3);
  });

  it('counts concurrent failures exactly (row lock), so parallel guessing cannot skip the lockout', async () => {
    const u = await newUser();
    const statuses = await Promise.all(Array.from({ length: 5 }, (_, i) => signIn({ email: u.email, password: `parallel ${i}` }).then((r) => r.status)));
    expect(statuses.sort()).toEqual([401, 401, 423, 423, 423]);
    expect((await creds(u.id)).locked_until).not.toBeNull();
  });

  it('refuses a Deactivated account with the generic 401 even with the right password', async () => {
    const u = await newUser('Deactivated');
    const res = await signIn({ email: u.email, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'InvalidCredentials' });
    expect(await sessions(u.id)).toEqual([]);
    expect(auditsFor(u.email)).toEqual([expect.objectContaining({ outcome: 'Denied', reason: 'AccountDeactivated' })]);
  });

  it('lets an Inactive account sign in (interim, until Inactive restrictions are decided)', async () => {
    const u = await newUser('Inactive');
    expect((await signIn({ email: u.email, password: PASSWORD })).status).toBe(201);
    const st = await pg.query(`SELECT status FROM users WHERE id = $1`, [u.id]);
    expect(st.rows[0].status).toBe('Inactive');
  });

  it('keeps one live session per app: a new sign-in supersedes the old one; other apps are separate', async () => {
    const u = await newUser();
    const first = (await (await signIn({ email: u.email, password: PASSWORD })).json()) as { sessionId: string };
    const second = (await (await signIn({ email: u.email, password: PASSWORD })).json()) as { sessionId: string };
    const app = await signIn({ email: u.email, password: PASSWORD, service: 'WAH4C' }, clinic);
    expect(app.status).toBe(201);

    const rows = await sessions(u.id);
    expect(rows.map((r) => [r.id === first.sessionId ? 'first' : r.id === second.sessionId ? 'second' : 'clinic', r.revoke_reason])).toEqual([
      ['first', 'Superseded'],
      ['second', null],
      ['clinic', null],
    ]);
    const [, , rec] = await outbox(u.id);
    expect(rec!.after).toMatchObject({ session: { service_code: 'WAH4C' }, superseded_session_ids: [] });
    const [, rec2] = await outbox(u.id);
    expect(rec2!.after).toMatchObject({ superseded_session_ids: [first.sessionId] });
  });

  it('refuses the portal to a user with no administrative scope after the password check: 403, no session, counters untouched, audited', async () => {
    const u = await newUser('Active', false);
    await pg.query(`UPDATE user_credentials SET failed_attempts = 1 WHERE user_id = $1`, [u.id]);
    const res = await signIn({ email: u.email, password: PASSWORD });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'NoPortalAccess' });
    expect(await sessions(u.id)).toEqual([]);
    expect((await creds(u.id)).failed_attempts).toBe(1);
    expect(auditsFor(u.email)).toEqual([expect.objectContaining({ outcome: 'Denied', reason: 'NoPortalAccess', actor: { type: 'User', id: u.id } })]);
    // A wrong password still gets the generic 401, so the 403 tells nothing to someone without the password.
    expect((await signIn({ email: u.email, password: 'wrong password' })).status).toBe(401);
    // The same user signs in through a WAH app (the app presents its own credentials).
    expect((await signIn({ email: u.email, password: PASSWORD }, clinic)).status).toBe(201);
    expect((await sessions(u.id))[0]!.service_id).not.toBeNull();
  });

  it('an app sign-in needs that app\'s own credentials: naming an app is not enough; audited', async () => {
    const u = await newUser('Active', false);
    const none = await signIn({ email: u.email, password: PASSWORD, service: 'WAH4C' });
    expect(none.status).toBe(401);
    expect(await none.json()).toEqual({ error: 'Unauthenticated', reason: 'MissingServiceCredentials' });
    const other = await signIn({ email: u.email, password: PASSWORD, service: 'WAH4H' }, clinic);
    expect(await other.json()).toEqual({ error: 'Unauthenticated', reason: 'InvalidServiceCredentials' });
    const bad = await signIn({ email: u.email, password: PASSWORD }, { authorization: `Basic ${Buffer.from('wah4c-x:wrong').toString('base64')}` });
    expect(bad.status).toBe(401);
    expect(await sessions(u.id)).toEqual([]);
    expect((await creds(u.id)).failed_attempts).toBe(0); // the app's refusal never touches the user's counters
    expect(auditsFor(u.email).map((a) => a.reason)).toEqual(['MissingServiceCredentials', 'InvalidServiceCredentials', 'InvalidServiceCredentials']);
  });

  it('rejects malformed input with 400 and never echoes the password', async () => {
    const res = await signIn({ email: 'not-an-email', password: 'super-secret-guess' });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain('super-secret-guess');
  });

  it('rolls back everything on a persistence failure, returns 500, and audits a Failure', async () => {
    const u = await newUser();
    await pg.query(`UPDATE user_credentials SET failed_attempts = 2 WHERE user_id = $1`, [u.id]);
    failOutbox = true;
    try {
      const res = await signIn({ email: u.email, password: PASSWORD });
      expect(res.status).toBe(500);
    } finally {
      failOutbox = false;
    }
    expect(await sessions(u.id)).toEqual([]);
    expect(await creds(u.id)).toEqual({ failed_attempts: 2, locked_until: null }); // reset rolled back
    const ll = await pg.query(`SELECT last_login_at FROM users WHERE id = $1`, [u.id]);
    expect(ll.rows[0].last_login_at).toBeNull();
    expect(auditsFor(u.email)).toEqual([expect.objectContaining({ outcome: 'Failure', reason: 'InternalError' })]);
  });
});
