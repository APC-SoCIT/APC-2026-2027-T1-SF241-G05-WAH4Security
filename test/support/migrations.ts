import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = join(__dirname, '..', '..');
const CLI = join(ROOT, 'node_modules', 'node-pg-migrate', 'bin', 'node-pg-migrate.js');

/** Runs the real migration CLI (the same one `pnpm db:migrate` uses) against a database. */
export async function migrate(databaseUrl: string, direction: 'up' | 'down', count?: number | 'all'): Promise<string> {
  const args = [CLI, direction, '--no-single-transaction', '-m', join(ROOT, 'migrations')];
  if (count === 'all') args.push(String(readdirSync(join(ROOT, 'migrations')).filter((f) => f.endsWith('.sql')).length));
  else if (count !== undefined) args.push(String(count));
  const { stdout } = await run(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, DATABASE_URL: databaseUrl },
  });
  return stdout;
}
