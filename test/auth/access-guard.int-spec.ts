/**
 * The global AccessGuard over HTTP against PostgreSQL 18: sessions (bearer token -> live session),
 * actor checks per CLAUDE.md section 5, deny-by-default, idle sliding, and audit of every refusal.
 * Uses a test-only controller; the app itself exposes only sign-in so far.
 */
import { Controller, Get, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import { AppModule } from '../../src/app.module';
import type { AuditRecord } from '../../src/common/audit/audit-record';
import { AUDIT_SINK } from '../../src/common/audit/audit.service';
import { CurrentPrincipal, type Principal } from '../../src/common/auth/principal';
import { newSessionToken } from '../../src/common/auth/session-token';
import { UseCase } from '../../src/common/auth/use-case.decorator';
import { createTestDatabase } from '../support/databases';
import { migrate } from '../support/migrations';

@Controller('probe')
class ProbeController {
  @Get('central')
  @UseCase('UC-FMG-01', 'CentralAdministrator')
  central(@CurrentPrincipal() me: Principal) {
    return me;
  }

  @Get('facility')
  @UseCase('UC-AGA-03', 'FacilityAdministrator')
  facility(@CurrentPrincipal() me: Principal) {
    return me;
  }

  @Get('either')
  @UseCase('UC-IAL-01', 'CentralAdministrator', 'FacilityAdministrator')
  either(@CurrentPrincipal() me: Principal) {
    return me;
  }

  @Get('anyone')
  @UseCase('UC-ASS-01', 'ServiceUser')
  anyone(@CurrentPrincipal() me: Principal) {
    return me;
  }

  @Get('undeclared')
  undeclared() {
    return 'should never be reached';
  }
}

describe('AccessGuard (integration)', () => {
  let tdb: Awaited<ReturnType<typeof createTestDatabase>>;
  let pg: Client;
  let app: INestApplication;
  let base: string;
  const audits: AuditRecord[] = [];
  let n = 0;
  let wah4c: string;

  const get = (path: string, token?: string, raw?: string) =>
    fetch(`${base}/probe/${path}`, { headers: raw ? { authorization: raw } : token ? { authorization: `Bearer ${token}` } : {} });

  const user = async (status: 'Active' | 'Inactive' | 'Deactivated' = 'Active') =>
    (
      await pg.query<{ id: string }>(
        `INSERT INTO users (email, display_name, status, deactivated_at)
         VALUES ($1, 'U', $2::account_status, CASE WHEN $2::account_status = 'Deactivated' THEN now() END) RETURNING id`,
        [`g${++n}@example.org`, status],
      )
    ).rows[0]!.id;
  const facility = async (status: 'Active' | 'Inactive' = 'Active') =>
    (await pg.query<{ id: string }>(`INSERT INTO facilities (code, name, status) VALUES ($1, 'F', $2) RETURNING id`, [`FAC${++n}`, status])).rows[0]!.id;
  const scope = async (userId: string, s: 'Central' | 'Facility', facilityId: string | null = null) =>
    (await pg.query<{ id: string }>(`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES ($1, $2, $3) RETURNING id`, [userId, s, facilityId])).rows[0]!.id;
  /** Creates a session directly (as sign-in would) and returns its raw token. */
  const session = async (userId: string, opts: { serviceId?: string | null; idle?: string; absolute?: string; lastSeen?: string } = {}) => {
    const { token, tokenHash } = newSessionToken();
    const r = await pg.query<{ id: string }>(
      `INSERT INTO user_sessions (user_id, service_id, token_hash, created_at, last_seen_at, idle_expires_at, absolute_expires_at)
       VALUES ($1, $2, $3, now() - interval '1 hour', now() + $6::interval, now() + $4::interval, now() + $5::interval) RETURNING id`,
      [userId, opts.serviceId ?? null, tokenHash, opts.idle ?? '30 minutes', opts.absolute ?? '7 hours', opts.lastSeen ?? '0 seconds'],
    );
    return { token, id: r.rows[0]!.id };
  };
  const lastAudit = () => audits[audits.length - 1]!;

  beforeAll(async () => {
    tdb = await createTestDatabase();
    await migrate(tdb.url, 'up');
    pg = new Client({ connectionString: tdb.url });
    await pg.connect();
    wah4c = (await pg.query<{ id: string }>(`INSERT INTO participating_services (code, name) VALUES ('WAH4C', 'WAH4Clinic') RETURNING id`)).rows[0]!.id;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot({ NODE_ENV: 'test', DATABASE_URL: tdb.url, MONGO_URL: 'mongodb://unused:unused@127.0.0.1:1/x' })],
      controllers: [ProbeController],
    })
      .overrideProvider(AUDIT_SINK)
      .useValue({ write: async (r: AuditRecord) => void audits.push(JSON.parse(JSON.stringify(r))) })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await pg.end();
    await tdb.drop();
  });

  describe('session check', () => {
    it('admits a live session and attaches the caller', async () => {
      const u = await user();
      const s = await session(u);
      const res = await get('anyone', s.token);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ userId: u, sessionId: s.id, serviceId: null, adminScope: null, adminFacilityId: null });
    });

    it.each([
      ['missing', undefined, undefined, 'MissingSessionToken'],
      ['malformed', undefined, 'Bearer not-a-token', 'MalformedAuthorization'],
      ['service credentials (Basic)', undefined, `Basic ${Buffer.from('id:secret').toString('base64')}`, 'MalformedAuthorization'],
      ['unknown', newSessionToken().token, undefined, 'InvalidOrExpiredSession'],
    ])('refuses a %s token with 401 and audits it', async (_label, token, raw, reason) => {
      const res = await get('anyone', token, raw);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Unauthenticated' });
      expect(lastAudit()).toMatchObject({ use_case_code: 'UC-ASS-01', outcome: 'Denied', reason, target: { type: 'endpoint', path: '/probe/anyone' } });
    });

    it('refuses revoked, idle-expired and absolute-expired sessions', async () => {
      const u = await user();
      const revoked = await session(u);
      await pg.query(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'Superseded' WHERE id = $1`, [revoked.id]);
      const idle = await session(await user(), { idle: '-1 second', lastSeen: '-31 minutes' });
      const absolute = await session(await user(), { idle: '-1 second', absolute: '-1 second', lastSeen: '-2 minutes' });
      for (const s of [revoked, idle, absolute]) {
        const res = await get('anyone', s.token);
        expect(res.status).toBe(401);
        expect(lastAudit().reason).toBe('InvalidOrExpiredSession');
      }
    });

    it('refuses sessions issued before the user’s sessions_valid_after', async () => {
      const u = await user();
      const s = await session(u); // created an hour ago
      await pg.query(`UPDATE users SET sessions_valid_after = now() - interval '5 minutes' WHERE id = $1`, [u]);
      expect((await get('anyone', s.token)).status).toBe(401);
    });

    it('refuses a Deactivated user even if a session row is still live; admits Inactive (interim)', async () => {
      const d = await user('Deactivated');
      expect((await get('anyone', (await session(d)).token)).status).toBe(401);
      const i = await user('Inactive');
      expect((await get('anyone', (await session(i)).token)).status).toBe(200);
    });

    it('slides the idle expiry (capped at the absolute expiry), at most once a minute', async () => {
      const u = await user();
      const s = await session(u, { idle: '5 minutes', lastSeen: '-2 minutes' });
      const idleOf = async () => (await pg.query<{ idle: Date; abs: Date; seen: Date }>(`SELECT idle_expires_at AS idle, absolute_expires_at AS abs, last_seen_at AS seen FROM user_sessions WHERE id = $1`, [s.id])).rows[0]!;

      expect((await get('anyone', s.token)).status).toBe(200);
      const after = await idleOf();
      expect((after.idle.getTime() - Date.now()) / 60_000).toBeGreaterThan(29.5);

      // Within the touch interval nothing is written.
      await pg.query(`UPDATE user_sessions SET idle_expires_at = now() + interval '10 minutes' WHERE id = $1`, [s.id]);
      expect((await get('anyone', s.token)).status).toBe(200);
      expect(((await idleOf()).idle.getTime() - Date.now()) / 60_000).toBeLessThan(10.1);

      // Near the absolute expiry, the idle expiry never passes it.
      const late = await session(await user(), { idle: '2 minutes', absolute: '3 minutes', lastSeen: '-2 minutes' });
      expect((await get('anyone', late.token)).status).toBe(200);
      const l = (await pg.query<{ idle: Date; abs: Date }>(`SELECT idle_expires_at AS idle, absolute_expires_at AS abs FROM user_sessions WHERE id = $1`, [late.id])).rows[0]!;
      expect(l.idle.getTime()).toBe(l.abs.getTime());
    });
  });

  describe('actor checks (CLAUDE.md section 5)', () => {
    it('Central-only: admits a Central Administrator; refuses Facility Administrators and plain users with 403', async () => {
      const c = await user();
      await scope(c, 'Central');
      const f = await user();
      await scope(f, 'Facility', await facility());
      const plain = await user();

      expect((await get('central', (await session(c)).token)).status).toBe(200);
      for (const u of [f, plain]) {
        const res = await get('central', (await session(u)).token);
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Forbidden' });
        expect(lastAudit()).toMatchObject({ use_case_code: 'UC-FMG-01', reason: 'WrongActor', actor: { type: 'User', id: u } });
      }
    });

    it('Facility-only: admits a Facility Administrator with their facility from the assignment; refuses Central', async () => {
      const fac = await facility();
      const f = await user();
      await scope(f, 'Facility', fac);
      const res = await get('facility', (await session(f)).token);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ adminScope: 'Facility', adminFacilityId: fac });

      const c = await user();
      await scope(c, 'Central');
      expect((await get('facility', (await session(c)).token)).status).toBe(403);
    });

    it('shared endpoints (decision 14) admit both administrators but not plain users', async () => {
      const c = await user();
      await scope(c, 'Central');
      const f = await user();
      await scope(f, 'Facility', await facility());
      expect((await get('either', (await session(c)).token)).status).toBe(200);
      expect((await get('either', (await session(f)).token)).status).toBe(200);
      expect((await get('either', (await session(await user())).token)).status).toBe(403);
    });

    it('a revoked scope no longer counts, and an Inactive facility disables its Facility Administrator', async () => {
      const c = await user();
      const a = await scope(c, 'Central');
      const s = await session(c);
      expect((await get('central', s.token)).status).toBe(200);
      await pg.query(`UPDATE administrative_assignments SET revoked_at = now() WHERE id = $1`, [a]);
      expect((await get('central', s.token)).status).toBe(403);

      const f = await user();
      await scope(f, 'Facility', await facility('Inactive'));
      expect((await get('facility', (await session(f)).token)).status).toBe(403);
    });

    it('administrator endpoints refuse participating-app sessions, even for a Central Administrator', async () => {
      const c = await user();
      await scope(c, 'Central');
      const appSession = await session(c, { serviceId: wah4c });
      expect((await get('central', appSession.token)).status).toBe(403);
      expect(lastAudit().reason).toBe('AppSessionOnPortalEndpoint');
      expect((await get('anyone', appSession.token)).status).toBe(200);
    });

    it('refuses endpoints without @UseCase (deny by default), even for a Central Administrator', async () => {
      const c = await user();
      await scope(c, 'Central');
      const res = await get('undeclared', (await session(c)).token);
      expect(res.status).toBe(403);
      expect(lastAudit()).toMatchObject({ use_case_code: null, reason: 'NoUseCaseDeclared' });
    });
  });

  it('never records tokens or token hashes in audit records', async () => {
    const s = await session(await user());
    await get('central', s.token);
    expect(JSON.stringify(audits)).not.toContain(s.token);
  });

  it('keeps sign-in public', async () => {
    const res = await fetch(`${base}/auth/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.org', password: 'x' }),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'InvalidCredentials' });
  });
});
