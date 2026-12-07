/**
 * Throwaway database infrastructure for integration tests and local runs.
 * PostgreSQL 18 (matching Neon) comes from the embedded-postgres package (no system install).
 * MongoDB uses the local `mongod` binary, always started with --auth so the
 * insert/find-only audit role (rule 5) is enforced exactly as in production.
 */
import { ChildProcess, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type EmbeddedPostgres from 'embedded-postgres' with { 'resolution-mode': 'import' };
import { createMongoClient } from '../../src/common/audit/mongo-client.factory';

export const PG_SUPERUSER = 'postgres';
export const MONGO_ROOT_USER = 'root';

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => (typeof addr === 'object' && addr ? resolve(addr.port) : reject(new Error('no port'))));
    });
  });
}

export interface PgHandle {
  pg: EmbeddedPostgres;
  dir: string;
  port: number;
  password: string;
  url(db: string): string;
}

export async function startPostgres(password: string): Promise<PgHandle> {
  const dir = mkdtempSync(join(tmpdir(), 'wahrden-pg-'));
  const port = await freePort();
  // embedded-postgres is ESM-only; load it natively (this runs in Jest's main process).
  const { default: EmbeddedPostgresCtor } = await import('embedded-postgres');
  const pg = new EmbeddedPostgresCtor({
    databaseDir: dir,
    port,
    user: PG_SUPERUSER,
    password,
    authMethod: 'scram-sha-256',
    persistent: false,
    // UTC everywhere (CLAUDE.md section 7: store timestamps in UTC).
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'timezone=UTC', '-c', 'listen_addresses=127.0.0.1'],
    onLog: () => undefined,
  });
  await pg.initialise();
  await pg.start();
  return {
    pg,
    dir,
    port,
    password,
    url: (db) => `postgres://${PG_SUPERUSER}:${encodeURIComponent(password)}@127.0.0.1:${port}/${db}`,
  };
}

export async function stopPostgres(h: PgHandle): Promise<void> {
  await h.pg.stop();
  rmSync(h.dir, { recursive: true, force: true });
}

export interface MongoHandle {
  proc: ChildProcess;
  dir: string;
  port: number;
  rootPassword: string;
  rootUrl: string;
}

/** The mongod binary to use (MONGOD_BIN, else `mongod` on PATH). */
export const mongodBin = (): string => process.env.MONGOD_BIN ?? 'mongod';

/**
 * Whether mongod can be started here. MongoDB is not connected to the app yet (TODO(audit-mongo)),
 * so machines without it (most Windows setups) still run every PostgreSQL-backed test.
 * Set REQUIRE_MONGO=1 to make a missing mongod an error instead.
 */
export function mongodAvailable(): boolean {
  const r = spawnSync(mongodBin(), ['--version'], { stdio: 'ignore', windowsHide: true });
  return !r.error && r.status === 0;
}

export async function startMongo(rootPassword: string): Promise<MongoHandle> {
  const dir = mkdtempSync(join(tmpdir(), 'wahrden-mongo-'));
  const port = await freePort();
  const proc = spawn(
    mongodBin(),
    ['--dbpath', dir, '--port', String(port), '--bind_ip', '127.0.0.1', '--auth', '--quiet'],
    { stdio: 'ignore' },
  );
  const exited = new Promise<never>((_, reject) =>
    proc.once('exit', (code) => reject(new Error(`mongod exited early (code ${code})`))),
  );

  // Localhost exception: the first user may be created without auth.
  const bootstrapUrl = `mongodb://127.0.0.1:${port}/?directConnection=true&serverSelectionTimeoutMS=500`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      const c = await Promise.race([createMongoClient(bootstrapUrl).connect(), exited]);
      await c.db('admin').command({ createUser: MONGO_ROOT_USER, pwd: rootPassword, roles: ['root'] });
      await c.close();
      break;
    } catch (e) {
      if (Date.now() > deadline || (e as Error).message.startsWith('mongod exited')) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  const rootUrl = `mongodb://${MONGO_ROOT_USER}:${encodeURIComponent(rootPassword)}@127.0.0.1:${port}/?authSource=admin&directConnection=true`;
  return { proc, dir, port, rootPassword, rootUrl };
}

export async function stopMongo(h: MongoHandle): Promise<void> {
  if (h.proc.exitCode === null) {
    const done = new Promise((r) => h.proc.once('exit', r));
    h.proc.kill('SIGTERM');
    await done;
  }
  rmSync(h.dir, { recursive: true, force: true });
}
