/**
 * Seeds participating services and their modules (C7: managed by seed data and ops scripts only).
 *
 *   pnpm db:seed                      # uses seeds/catalog.json
 *   pnpm db:seed path/to/catalog.json
 *
 * Idempotent: inserts what is missing and updates names that changed. Never deletes or
 * deactivates anything, and refuses to move an existing module to a different service.
 * Every change is audited through the outbox in the same transaction.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client, type ClientBase } from 'pg';
import { auditOpsChange } from './outbox';

const SCRIPT = 'seed-catalog';

export interface Catalog {
  services: { code: string; name: string }[];
  modules: { code: string; name: string; service: string }[];
}

export interface SeedResult {
  inserted: string[];
  updated: string[];
  unchanged: string[];
}

export function parseCatalog(raw: unknown): Catalog {
  const c = raw as Partial<Catalog>;
  const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
  if (!Array.isArray(c?.services) || !Array.isArray(c?.modules)) throw new Error('catalog needs "services" and "modules" arrays');
  for (const s of c.services) if (!isStr(s?.code) || !isStr(s?.name)) throw new Error(`invalid service entry: ${JSON.stringify(s)}`);
  for (const m of c.modules)
    if (!isStr(m?.code) || !isStr(m?.name) || !isStr(m?.service)) throw new Error(`invalid module entry: ${JSON.stringify(m)}`);
  const dup = (xs: string[]) => xs.find((x, i) => xs.indexOf(x) !== i);
  const d = dup(c.services.map((s) => s.code)) ?? dup(c.modules.map((m) => m.code));
  if (d) throw new Error(`duplicate code in catalog: ${d}`);
  const codes = new Set(c.services.map((s) => s.code));
  const orphan = c.modules.find((m) => !codes.has(m.service));
  if (orphan) throw new Error(`module ${orphan.code} names service ${orphan.service}, which is not in the catalog`);
  return { services: c.services, modules: c.modules };
}

/** Runs inside one transaction; the caller's client must not already be in one. */
export async function seedCatalog(db: ClientBase, catalog: Catalog): Promise<SeedResult> {
  const result: SeedResult = { inserted: [], updated: [], unchanged: [] };
  await db.query('BEGIN');
  try {
    for (const s of catalog.services) {
      const before = (await db.query(`SELECT id, code, name FROM participating_services WHERE code = $1 FOR UPDATE`, [s.code])).rows[0];
      if (!before) {
        const after = (await db.query(`INSERT INTO participating_services (code, name) VALUES ($1, $2) RETURNING id, code, name`, [s.code, s.name])).rows[0];
        await auditOpsChange(db, { script: SCRIPT, action: 'RegisterParticipatingService', aggregateType: 'participating_service', aggregateId: after.id, before: null, after });
        result.inserted.push(`service ${s.code}`);
      } else if (before.name !== s.name) {
        const after = (await db.query(`UPDATE participating_services SET name = $2 WHERE id = $1 RETURNING id, code, name`, [before.id, s.name])).rows[0];
        await auditOpsChange(db, { script: SCRIPT, action: 'RenameParticipatingService', aggregateType: 'participating_service', aggregateId: after.id, before, after });
        result.updated.push(`service ${s.code}`);
      } else result.unchanged.push(`service ${s.code}`);
    }

    for (const m of catalog.modules) {
      const svc = (await db.query(`SELECT id FROM participating_services WHERE code = $1`, [m.service])).rows[0];
      if (!svc) throw new Error(`service ${m.service} not found for module ${m.code}`);
      const before = (await db.query(`SELECT id, code, name, service_id FROM modules WHERE code = $1 FOR UPDATE`, [m.code])).rows[0];
      if (!before) {
        const after = (await db.query(
          `INSERT INTO modules (code, name, service_id) VALUES ($1, $2, $3) RETURNING id, code, name, service_id`,
          [m.code, m.name, svc.id],
        )).rows[0];
        await auditOpsChange(db, { script: SCRIPT, action: 'RegisterModule', aggregateType: 'module', aggregateId: after.id, before: null, after });
        result.inserted.push(`module ${m.code}`);
      } else if (before.service_id !== svc.id) {
        throw new Error(`module ${m.code} already belongs to another service; moving modules is not supported`);
      } else if (before.name !== m.name) {
        const after = (await db.query(`UPDATE modules SET name = $2 WHERE id = $1 RETURNING id, code, name, service_id`, [before.id, m.name])).rows[0];
        await auditOpsChange(db, { script: SCRIPT, action: 'RenameModule', aggregateType: 'module', aggregateId: after.id, before, after });
        result.updated.push(`module ${m.code}`);
      } else result.unchanged.push(`module ${m.code}`);
    }
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const file = process.argv[2] ?? join(__dirname, '..', '..', 'seeds', 'catalog.json');
  const catalog = parseCatalog(JSON.parse(readFileSync(file, 'utf8')));
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const r = await seedCatalog(db, catalog);
    console.log(`Catalog seeded: ${r.inserted.length} inserted, ${r.updated.length} renamed, ${r.unchanged.length} unchanged.`);
    for (const x of r.inserted) console.log(`  + ${x}`);
    for (const x of r.updated) console.log(`  ~ ${x}`);
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch((e: Error) => {
    console.error(`seed-catalog failed: ${e.message}`);
    process.exit(1);
  });
}
