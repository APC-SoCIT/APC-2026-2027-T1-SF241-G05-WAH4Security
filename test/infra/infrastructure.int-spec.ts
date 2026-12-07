import { createMongoClient } from '../../src/common/audit/mongo-client.factory';
import { Client } from 'pg';
import { createTestDatabase } from '../support/databases';

describe('Integration infrastructure', () => {
  it('runs PostgreSQL 18 (same major as Neon) in UTC with citext and pgcrypto available', async () => {
    const db = await createTestDatabase();
    const c = new Client({ connectionString: db.url });
    await c.connect();
    try {
      const v = await c.query<{ server_version_num: string }>('SHOW server_version_num');
      expect(Number(v.rows[0]!.server_version_num)).toBeGreaterThanOrEqual(180000);
      expect(Number(v.rows[0]!.server_version_num)).toBeLessThan(190000);
      const tz = await c.query<{ TimeZone: string }>('SHOW timezone');
      expect(tz.rows[0]!.TimeZone).toBe('UTC');
      await c.query('CREATE EXTENSION citext');
      await c.query('CREATE EXTENSION pgcrypto');
      const r = await c.query<{ eq: boolean }>("SELECT 'A@X.org'::citext = 'a@x.org'::citext AS eq");
      expect(r.rows[0]!.eq).toBe(true);
    } finally {
      await c.end();
      await db.drop();
    }
  });

  // Skipped when mongod is not installed (see test/support/global-setup.ts).
  (process.env.TEST_MONGO_PORT ? it : it.skip)('runs mongod with authentication enforced', async () => {
    const port = process.env.TEST_MONGO_PORT;
    const anon = await createMongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`).connect();
    await expect(anon.db('probe').collection('x').insertOne({ a: 1 })).rejects.toThrow(/auth/i);
    await anon.close();

    const root = await createMongoClient(process.env.TEST_MONGO_ROOT_URL!).connect();
    await expect(root.db('probe').collection('x').insertOne({ a: 1 })).resolves.toBeDefined();
    await root.close();
  });
});
