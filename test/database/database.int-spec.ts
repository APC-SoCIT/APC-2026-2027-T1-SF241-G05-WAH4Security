/**
 * The DatabaseModule's building blocks against a real PostgreSQL 18 with the full schema:
 * typed queries work, transactions commit or roll back as a unit, and connections are returned.
 */
import { sql } from 'kysely';
import { createDatabase, type Database, withTransaction } from '../../src/common/database/database';
import { createTestDatabase } from '../support/databases';
import { migrate } from '../support/migrations';

describe('Database (integration)', () => {
  let tdb: Awaited<ReturnType<typeof createTestDatabase>>;
  let db: Database;
  let n = 0;
  const code = () => `ITS${++n}`;
  const serviceCount = async (c: string) =>
    Number((await db.selectFrom('participating_services').select(sql<string>`count(*)`.as('n')).where('code', '=', c).executeTakeFirstOrThrow()).n);

  beforeAll(async () => {
    tdb = await createTestDatabase();
    await migrate(tdb.url, 'up');
    db = createDatabase(tdb.url, { max: 2 });
  });
  afterAll(async () => {
    await db.destroy();
    await tdb.drop();
  });

  it('runs typed queries against the migrated schema', async () => {
    const r = await db.selectNoFrom(sql<string>`current_setting('server_version_num')`.as('v')).executeTakeFirstOrThrow();
    expect(Number(r.v)).toBeGreaterThanOrEqual(180000);
    const users = await db.selectFrom('users').select(['id', 'email']).execute();
    expect(users).toEqual([]);
  });

  it('commits a successful transaction', async () => {
    const c = code();
    const row = await withTransaction(db, (tx) =>
      tx.insertInto('participating_services').values({ code: c, name: 'Committed' }).returning(['id', 'active']).executeTakeFirstOrThrow(),
    );
    expect(row.active).toBe(true);
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/); // uuid_generate_v7() default
    expect(await serviceCount(c)).toBe(1);
  });

  it('rolls back every write when the callback throws, and rethrows', async () => {
    const c = code();
    await expect(
      withTransaction(db, async (tx) => {
        await tx.insertInto('participating_services').values({ code: c, name: 'Rolled back' }).execute();
        throw new Error('fail after write');
      }),
    ).rejects.toThrow('fail after write');
    expect(await serviceCount(c)).toBe(0);
  });

  it('rolls back when the database rejects a statement (constraint violation)', async () => {
    const c = code();
    await expect(
      withTransaction(db, async (tx) => {
        await tx.insertInto('participating_services').values({ code: c, name: 'First' }).execute();
        await tx.insertInto('participating_services').values({ code: c, name: 'Duplicate' }).execute();
      }),
    ).rejects.toThrow(/participating_services_code_key/);
    expect(await serviceCount(c)).toBe(0);
  });

  it('returns every connection to the pool, after commits and rollbacks alike', async () => {
    const pdb = createDatabase(tdb.url, { max: 2 });
    try {
      // More transactions than connections: they only all finish if each one releases its client.
      const runs = Array.from({ length: 6 }, (_, i) =>
        withTransaction(pdb, async (tx) => {
          await tx.selectFrom('users').select('id').execute();
          if (i % 2) throw new Error('rollback');
        }).catch(() => 'rolled back'),
      );
      await expect(Promise.all(runs)).resolves.toHaveLength(6);
    } finally {
      await pdb.destroy();
    }
  });
});
