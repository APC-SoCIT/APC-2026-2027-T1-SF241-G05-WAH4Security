/**
 * Shared harness for service-layer use-case tests: a migrated PostgreSQL 18 database, the Nest
 * application context (no HTTP), an in-memory audit sink, and fixtures that insert rows directly.
 */
import type { INestApplicationContext, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hash } from 'argon2';
import { Client } from 'pg';
import { AppModule } from '../../src/app.module';
import type { AuditRecord } from '../../src/common/audit/audit-record';
import { AUDIT_SINK } from '../../src/common/audit/audit.service';
import { newSessionToken } from '../../src/common/auth/session-token';
import type { UserCaller } from '../../src/common/use-case/caller';
import { createTestDatabase } from './databases';
import { migrate } from './migrations';

export const PASSWORD = 'correct horse battery staple';

export interface Harness {
  pg: Client;
  /** The test database's connection URL (for a second app over the same database). */
  url: string;
  app: INestApplicationContext;
  get<T>(t: Type<T>): T;
  /** Denied/Failure records written straight to the sink. */
  direct: AuditRecord[];
  /** Success records in the outbox, oldest first. */
  outbox(): Promise<AuditRecord[]>;
  close(): Promise<void>;
  fx: Fixtures;
}

export interface HarnessOptions {
  /** Extra environment variables for the app (e.g. MONGO_URL for the MongoDB tests). */
  env?: Record<string, string>;
  /** Keep the configured audit sink instead of capturing Denied/Failure records in `direct`. */
  realAuditSink?: boolean;
}

export async function startHarness(extraProviders: { provide: unknown; useValue: unknown }[] = [], opts: HarnessOptions = {}): Promise<Harness> {
  const tdb = await createTestDatabase();
  await migrate(tdb.url, 'up');
  const pg = new Client({ connectionString: tdb.url });
  await pg.connect();
  const direct: AuditRecord[] = [];
  let builder = Test.createTestingModule({
    imports: [AppModule.forRoot({ NODE_ENV: 'test', DATABASE_URL: tdb.url, AUDIT_RELAY_INTERVAL_MS: '0', ...opts.env })],
  });
  if (!opts.realAuditSink) {
    builder = builder.overrideProvider(AUDIT_SINK).useValue({ write: async (r: AuditRecord) => void direct.push(JSON.parse(JSON.stringify(r))) });
  }
  for (const p of extraProviders) builder = builder.overrideProvider(p.provide).useValue(p.useValue);
  const moduleRef = await builder.compile();
  const app = await moduleRef.init();
  return {
    pg,
    url: tdb.url,
    app,
    get: (t) => app.get(t),
    direct,
    outbox: async () => (await pg.query<{ payload: AuditRecord }>(`SELECT payload FROM outbox_events ORDER BY id`)).rows.map((r) => r.payload),
    close: async () => {
      await app.close();
      await pg.end();
      await tdb.drop();
    },
    fx: fixtures(pg),
  };
}

export type Fixtures = ReturnType<typeof fixtures>;

function fixtures(pg: Client) {
  let n = 0;
  const one = async (sql: string, params: unknown[] = []) => (await pg.query<{ id: string }>(sql, params)).rows[0]!.id;
  let passwordHash: Promise<string> | undefined;
  const fx = {
    async user(opts: { status?: 'Active' | 'Inactive' | 'Deactivated'; password?: boolean; email?: string } = {}) {
      const status = opts.status ?? 'Active';
      const id = await one(
        `INSERT INTO users (email, display_name, status, deactivated_at)
         VALUES ($1, 'Test User', $2::account_status, CASE WHEN $2::account_status = 'Deactivated' THEN now() END) RETURNING id`,
        [opts.email ?? `u${++n}-${Date.now()}@example.org`, status],
      );
      if (opts.password !== false) {
        passwordHash ??= hash(PASSWORD, { type: 2 });
        await pg.query(`INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)`, [id, await passwordHash]);
      }
      return id;
    },
    facility: (status: 'Active' | 'Inactive' = 'Active') =>
      one(`INSERT INTO facilities (code, name, status) VALUES ($1, 'Facility', $2) RETURNING id`, [`FAC${++n}`, status]),
    service: (code?: string) =>
      one(`INSERT INTO participating_services (code, name) VALUES ($1, 'Service') RETURNING id`, [code ?? `SVC${++n}`]),
    async module(serviceId?: string) {
      return one(`INSERT INTO modules (code, name, service_id) VALUES ($1, 'Module', $2) RETURNING id`, [
        `mod${++n}`,
        serviceId ?? (await fx.service()),
      ]);
    },
    role: (code?: string) => one(`INSERT INTO roles (code, name) VALUES ($1, 'Role') RETURNING id`, [code ?? `role${++n}`]),
    permission: (moduleId: string | null = null) =>
      one(`INSERT INTO permissions (code, name, action, module_id) VALUES ($1, 'Permission', 'read', $2) RETURNING id`, [`perm${++n}`, moduleId]),
    rolePermission: (roleId: string, permissionId: string) =>
      pg.query(`INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2)`, [roleId, permissionId]),
    moduleStatus: (facilityId: string, moduleId: string, status: 'Enabled' | 'Disabled' | 'Removed') =>
      pg.query(
        `INSERT INTO facility_modules (facility_id, module_id, status) VALUES ($1, $2, $3)
         ON CONFLICT (facility_id, module_id) DO UPDATE SET status = EXCLUDED.status, changed_at = now()`,
        [facilityId, moduleId, status],
      ),
    scope: (userId: string, scope: 'Central' | 'Facility', facilityId: string | null = null) =>
      one(`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES ($1, $2, $3) RETURNING id`, [userId, scope, facilityId]),
    /** A live session; returns a caller for service methods. */
    async session(userId: string, opts: { serviceId?: string | null } = {}): Promise<UserCaller> {
      const { tokenHash } = newSessionToken();
      const sessionId = await one(
        `INSERT INTO user_sessions (user_id, service_id, token_hash, idle_expires_at, absolute_expires_at)
         VALUES ($1, $2, $3, now() + interval '30 minutes', now() + interval '8 hours') RETURNING id`,
        [userId, opts.serviceId ?? null, tokenHash],
      );
      return { userId, sessionId };
    },
    async central(): Promise<UserCaller> {
      const u = await fx.user();
      await fx.scope(u, 'Central');
      return fx.session(u);
    },
    async facilityAdmin(facilityId?: string): Promise<UserCaller & { facilityId: string }> {
      const f = facilityId ?? (await fx.facility());
      const u = await fx.user();
      await fx.scope(u, 'Facility', f);
      return { ...(await fx.session(u)), facilityId: f };
    },
    async plainUser(): Promise<UserCaller> {
      return fx.session(await fx.user());
    },
    affiliate: (userId: string, facilityId: string) =>
      one(`INSERT INTO user_facilities (user_id, facility_id) VALUES ($1, $2) RETURNING id`, [userId, facilityId]),
  };
  return fx;
}

/** Asserts a rejected promise is a UseCaseError of the given kind/code. */
export async function expectUseCaseError(p: Promise<unknown>, kind: string, code?: string): Promise<void> {
  await expect(p).rejects.toMatchObject({ name: 'UseCaseError', kind, ...(code ? { code } : {}) });
}

let dohSeq = 0;
/** The UC-FMG-01 fields the frontend requires: a unique DOH facility code and the system (WAH group). */
export const facilityForm = (wahGroup: 'WAH4C' | 'WAH4H' = 'WAH4C') => ({ dohCode: `DOH-T-${process.pid}-${++dohSeq}`, wahGroup });
