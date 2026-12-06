/**
 * Creates the first WAH Central Administrator (C5: admin scopes are managed by an ops script only).
 *
 *   pnpm ops:bootstrap-admin --email admin@example.org --name "First Admin"
 *
 * The password is read from WAHRDEN_BOOTSTRAP_PASSWORD, or prompted for (hidden) when unset.
 * It is hashed with argon2id and never printed or logged (rule 3).
 *
 * Refuses to run when a live Central Administrator already exists: after bootstrap, further
 * admins are created by whichever use case the lead developers assign (open question C5).
 * The user, credential and Central scope are written in one transaction with an outbox audit record.
 */
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { hash } from 'argon2';
import { Client, type ClientBase } from 'pg';
import { MIN_PASSWORD_LENGTH } from '../../src/common/auth/password-policy';
import { auditOpsChange } from './outbox';

const SCRIPT = 'bootstrap-central-admin';
export { MIN_PASSWORD_LENGTH };

export class BootstrapRefusedError extends Error {
  override name = 'BootstrapRefusedError';
}

export async function bootstrapCentralAdmin(
  db: ClientBase,
  input: { email: string; displayName: string; password: string },
): Promise<{ userId: string }> {
  const email = input.email.trim();
  const displayName = input.displayName.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BootstrapRefusedError('email is not valid');
  if (!displayName) throw new BootstrapRefusedError('display name is required');
  if (input.password.length < MIN_PASSWORD_LENGTH)
    throw new BootstrapRefusedError(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);

  // Hash before opening the transaction so the lock is not held during the slow KDF.
  const passwordHash = await hash(input.password, { type: 2 /* argon2id */ });

  await db.query('BEGIN');
  try {
    // Serialise concurrent bootstrap runs.
    await db.query(`SELECT pg_advisory_xact_lock(hashtext('wahrden:bootstrap-central-admin'))`);
    const existing = await db.query(`SELECT 1 FROM administrative_assignments WHERE scope = 'Central' AND revoked_at IS NULL LIMIT 1`);
    if (existing.rowCount) throw new BootstrapRefusedError('a Central Administrator already exists; bootstrap runs only once');
    const taken = await db.query(`SELECT 1 FROM users WHERE email = $1`, [email]);
    if (taken.rowCount) throw new BootstrapRefusedError('a user with this email already exists');

    const user = (await db.query(
      `INSERT INTO users (email, display_name) VALUES ($1, $2) RETURNING id, email, display_name, status, created_at`,
      [email, displayName],
    )).rows[0];
    await db.query(`INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)`, [user.id, passwordHash]);
    const scope = (await db.query(
      `INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Central') RETURNING id, scope, granted_at`,
      [user.id],
    )).rows[0];

    await auditOpsChange(db, {
      script: SCRIPT,
      action: 'BootstrapCentralAdministrator',
      aggregateType: 'user',
      aggregateId: user.id,
      before: null,
      after: { user, administrativeAssignment: scope }, // never the password or its hash
    });
    await db.query('COMMIT');
    return { userId: user.id };
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const write = (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput;
    (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.startsWith(question)) write.call(rl, question);
    };
    rl.question(question, (answer) => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function readPassword(): Promise<string> {
  const fromEnv = process.env.WAHRDEN_BOOTSTRAP_PASSWORD;
  if (fromEnv) return fromEnv;
  if (!process.stdin.isTTY) throw new BootstrapRefusedError('set WAHRDEN_BOOTSTRAP_PASSWORD or run in a terminal');
  const first = await promptHidden('Password: ');
  const second = await promptHidden('Repeat password: ');
  if (first !== second) throw new BootstrapRefusedError('passwords do not match');
  return first;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
  if (!values.email || !values.name) throw new BootstrapRefusedError('usage: --email <email> --name "<display name>"');
  const password = await readPassword();
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const { userId } = await bootstrapCentralAdmin(db, { email: values.email, displayName: values.name, password });
    console.log(`Central Administrator created (user id ${userId}).`);
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch((e: Error) => {
    console.error(`bootstrap-central-admin failed: ${e.message}`);
    process.exit(1);
  });
}
