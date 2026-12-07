import { randomBytes } from 'node:crypto';
import { mongodAvailable, startMongo, startPostgres } from './infra';

/**
 * Starts PostgreSQL 18 (embedded, all platforms) and, when installed, mongod --auth, once per
 * integration run. Connection details reach the tests through process.env (tests run in band).
 * Without mongod only the MongoDB infrastructure test is skipped; nothing else uses MongoDB yet.
 */
export default async function globalSetup(): Promise<void> {
  const pg = await startPostgres(randomBytes(18).toString('base64url'));
  process.env.TEST_PG_ADMIN_URL = pg.url('postgres');
  process.env.TEST_PG_PORT = String(pg.port);
  process.env.TEST_PG_PASSWORD = pg.password;

  let mongo;
  if (mongodAvailable()) {
    mongo = await startMongo(randomBytes(18).toString('base64url'));
    process.env.TEST_MONGO_ROOT_URL = mongo.rootUrl;
    process.env.TEST_MONGO_PORT = String(mongo.port);
  } else if (process.env.REQUIRE_MONGO === '1') {
    throw new Error('mongod not found (set MONGOD_BIN or install MongoDB), and REQUIRE_MONGO=1.');
  } else {
    console.log('\n[integration] mongod not found: skipping the MongoDB infrastructure test (MongoDB is not connected to the app yet).');
  }
  (globalThis as Record<string, unknown>).__WAHRDEN_INFRA__ = { pg, mongo };
}
