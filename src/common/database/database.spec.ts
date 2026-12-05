import { Test } from '@nestjs/testing';
import {
  CompiledQuery,
  DatabaseConnection,
  Driver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  QueryResult,
  TransactionSettings,
} from 'kysely';
import { AppModule } from '../../app.module';
import { DATABASE, type Database, withTransaction } from './database';
import type { DB } from './db.types';

/** A driver that records the transaction protocol instead of talking to PostgreSQL. */
class RecordingDriver implements Driver {
  readonly log: string[] = [];
  private readonly connection: DatabaseConnection = {
    executeQuery: async <R>(q: CompiledQuery): Promise<QueryResult<R>> => {
      this.log.push(`query:${q.sql}`);
      return { rows: [] };
    },
    // eslint-disable-next-line require-yield
    streamQuery: async function* () {
      throw new Error('not used');
    },
  };
  async init(): Promise<void> {}
  async acquireConnection(): Promise<DatabaseConnection> {
    this.log.push('acquire');
    return this.connection;
  }
  async beginTransaction(_c: DatabaseConnection, s: TransactionSettings): Promise<void> {
    this.log.push(s.isolationLevel ? `begin:${s.isolationLevel}` : 'begin');
  }
  async commitTransaction(): Promise<void> {
    this.log.push('commit');
  }
  async rollbackTransaction(): Promise<void> {
    this.log.push('rollback');
  }
  async releaseConnection(): Promise<void> {
    this.log.push('release');
  }
  async destroy(): Promise<void> {
    this.log.push('destroy');
  }
}

function recordingDb(): { db: Database; log: string[] } {
  const driver = new RecordingDriver();
  const db = new Kysely<DB>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (k) => new PostgresIntrospector(k),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { db, log: driver.log };
}

describe('withTransaction', () => {
  it('commits when the callback resolves and returns its value', async () => {
    const { db, log } = recordingDb();
    const out = await withTransaction(db, async (tx) => {
      await tx.selectFrom('users').select('id').execute();
      return 42;
    });
    expect(out).toBe(42);
    expect(log).toEqual(['acquire', 'begin', 'query:select "id" from "users"', 'commit', 'release']);
  });

  it('rolls back, rethrows the original error, and still releases the connection', async () => {
    const { db, log } = recordingDb();
    const boom = new Error('boom');
    await expect(
      withTransaction(db, async (tx) => {
        await tx.selectFrom('users').select('id').execute();
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(log).toEqual(['acquire', 'begin', 'query:select "id" from "users"', 'rollback', 'release']);
  });

  it('applies the requested isolation level', async () => {
    const { db, log } = recordingDb();
    await withTransaction(db, async () => undefined, { isolationLevel: 'serializable' });
    expect(log).toEqual(['acquire', 'begin:serializable', 'commit', 'release']);
  });
});

describe('DatabaseModule', () => {
  const env = {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://u:p@127.0.0.1:1/unreachable',
    MONGO_URL: 'mongodb://u:p@localhost:27017/audit',
  };

  it('provides one Kysely instance without connecting, and destroys it on shutdown', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] }).compile();
    const app = moduleRef.createNestApplication();
    await app.init(); // must not need a reachable database

    const db = app.get<Database>(DATABASE);
    expect(db).toBeInstanceOf(Kysely);
    const destroy = jest.spyOn(db, 'destroy');

    await app.close();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
