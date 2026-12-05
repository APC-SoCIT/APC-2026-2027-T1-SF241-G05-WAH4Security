import { randomBytes } from 'node:crypto';
import { startMongo, startPostgres } from './infra';

/**
 * Starts PostgreSQL 18 and mongod --auth once per integration run.
 * Connection details reach the tests through process.env (tests run in band).
 */
export default async function globalSetup(): Promise<void> {
  const pg = await startPostgres(randomBytes(18).toString('base64url'));
  const mongo = await startMongo(randomBytes(18).toString('base64url'));
  (globalThis as Record<string, unknown>).__WAHRDEN_INFRA__ = { pg, mongo };

  process.env.TEST_PG_ADMIN_URL = pg.url('postgres');
  process.env.TEST_PG_PORT = String(pg.port);
  process.env.TEST_PG_PASSWORD = pg.password;
  process.env.TEST_MONGO_ROOT_URL = mongo.rootUrl;
  process.env.TEST_MONGO_PORT = String(mongo.port);
}
