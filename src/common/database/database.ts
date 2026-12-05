import { Logger } from '@nestjs/common';
import { IsolationLevel, Kysely, PostgresDialect, Transaction } from 'kysely';
import { Pool, PoolConfig } from 'pg';
import type { DB } from './db.types';

/** Injection token for the application's single Kysely instance (one pg Pool behind it). */
export const DATABASE = Symbol('DATABASE');

/** Typed query builder over the WAHrden schema. Table types are generated: `pnpm db:codegen`. */
export type Database = Kysely<DB>;
export type Tx = Transaction<DB>;

const logger = new Logger('Database');

/**
 * The only way WAHrden opens its relational connection pool.
 *
 * The pool connects lazily, so building the app never needs a reachable database.
 * Neon suspends idle computes and drops their connections; pg reports that as an `error`
 * event on the idle client, which would crash the process if nobody listened. We log it
 * (message only: connection strings must never reach the logs, rule 3) and let the pool
 * replace the client on next use.
 */
export function createDatabase(connectionString: string, options: Omit<PoolConfig, 'connectionString'> = {}): Database {
  const pool = new Pool({
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...options,
    connectionString,
  });
  pool.on('error', (err) => logger.warn(`Idle database client failed and was discarded: ${err.message}`));
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}

/**
 * Runs `fn` in one transaction: COMMIT when it resolves, ROLLBACK when it throws (the error is
 * rethrown), and the connection goes back to the pool either way. Use it for every state change
 * so a failed change leaves no partial writes (rule 4).
 */
export function withTransaction<T>(
  db: Database,
  fn: (tx: Tx) => Promise<T>,
  options: { isolationLevel?: IsolationLevel } = {},
): Promise<T> {
  const builder = db.transaction();
  return (options.isolationLevel ? builder.setIsolationLevel(options.isolationLevel) : builder).execute(fn);
}
