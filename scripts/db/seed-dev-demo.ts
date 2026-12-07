/**
 * DEV ONLY. Demo data for the portal (frontend team's request, 7 Dec 2026), on the Neon dev branch.
 *
 *   pnpm db:seed:dev-facilities      # first: the ten DEMO-* facilities
 *   pnpm db:seed:dev-demo
 *
 * Adds, if missing (idempotent, never deletes):
 *  - demo modules for WAH4C (DEMO-*), the starting modules of each facility type (frontend
 *    TYPE_MODULES; used by UC-FMG-01 for facilities onboarded afterwards), demo permissions, and roles: Super Admin (SUPERVISORY, role
 *    scope Central), Facility Admin (ADMINISTRATOR, Facility) and Physician / Nurse / Encoder;
 *  - module availability at three facilities of different types (Enabled, one Disabled, one
 *    ConfigFailed) and their grantable-role allowlists;
 *  - people in every account status: Pending Activation (link Sent, link Failed), Active,
 *    Inactive, Deactivated, each with access at a demo facility;
 *  - governance requests in every state (Pending, Approved, Rejected), but ONLY when
 *    DEV_SEED_FACILITY_ADMIN_EMAIL names an existing Facility Admin (live Facility scope) and the
 *    `dev-seeder@example.test` Central account exists. This script never creates an administrator.
 *
 * Passwords: Active / Inactive / Deactivated demo people get a password only when
 * DEV_SEED_USER_PASSWORD (at least 12 characters) is set; it is hashed with argon2id and never
 * printed. Activation-link tokens are random, never printed, and only their hashes are stored.
 * Every change is audited through the outbox (System actor, source ops:seed-dev-demo).
 */
import { hash } from 'argon2';
import { Client, type ClientBase } from 'pg';
import { MIN_PASSWORD_LENGTH } from '../../src/common/auth/password-policy';
import { newSessionToken } from '../../src/common/auth/session-token';
import { auditOpsChange } from './outbox';

const SCRIPT = 'seed-dev-demo';

const MODULES = [
  { code: 'DEMO-ITR', name: 'Patient ITR' },
  { code: 'DEMO-CONSULT', name: 'Consultation' },
  { code: 'DEMO-NCD', name: 'NCD' },
  { code: 'DEMO-MATERNAL', name: 'Maternal Care' },
  { code: 'DEMO-ABTC', name: 'Animal Bite Treatment Center (ABTC)' },
];
/** Starting modules per facility type (frontend data.ts TYPE_MODULES; Rural Health Unit: all). */
const TYPE_MODULES: Record<string, string[]> = {
  'Rural Health Unit': MODULES.map((m) => m.code),
  'Private YAKAP facility': ['DEMO-ITR', 'DEMO-CONSULT', 'DEMO-NCD'],
  'OPD Hospital with YAKAP': ['DEMO-ITR', 'DEMO-CONSULT', 'DEMO-NCD'],
  'Private facility with MCP': ['DEMO-MATERNAL', 'DEMO-ITR'],
  'Private facility with ABTC': ['DEMO-ABTC'],
};
const ROLES = [
  { code: 'SUPERVISORY', name: 'Super Admin', scope: 'Central', perms: [] as string[] },
  { code: 'ADMINISTRATOR', name: 'Facility Admin', scope: 'Facility', perms: [] as string[] },
  { code: 'PHYSICIAN', name: 'Physician', scope: 'Service', perms: ['DEMO-ITR-VIEW', 'DEMO-CONSULT-EDIT', 'DEMO-NCD-EDIT', 'DEMO-MATERNAL-EDIT'] },
  { code: 'NURSE', name: 'Nurse', scope: 'Service', perms: ['DEMO-ITR-VIEW', 'DEMO-CONSULT-VIEW', 'DEMO-MATERNAL-EDIT'] },
  { code: 'ENCODER', name: 'Encoder', scope: 'Service', perms: ['DEMO-ITR-EDIT'] },
];
/** Three demo facilities of different types and the modules each has (frontend TYPE_MODULES, roughly). */
const FACILITIES: { code: string; enabled: string[]; disabled?: string[]; failed?: string[] }[] = [
  { code: 'DEMO-PSG-01', enabled: ['DEMO-ITR', 'DEMO-CONSULT', 'DEMO-NCD', 'DEMO-MATERNAL'], failed: ['DEMO-ABTC'] }, // Rural Health Unit
  { code: 'DEMO-MKT-01', enabled: ['DEMO-MATERNAL', 'DEMO-ITR'], disabled: ['DEMO-CONSULT'] }, // Private facility with MCP
  { code: 'DEMO-PRQ-01', enabled: ['DEMO-ITR', 'DEMO-CONSULT', 'DEMO-NCD'] }, // OPD Hospital with YAKAP
];
const PEOPLE = [
  { email: 'demo.pending.sent@example.test', first: 'Lea', middle: 'Santos', last: 'Mercado', status: 'PendingActivation', link: 'Sent', facility: 'DEMO-PSG-01', role: 'NURSE' },
  { email: 'demo.pending.failed@example.invalid', first: 'Mark', middle: 'Reyes', last: 'Dizon', status: 'PendingActivation', link: 'Failed', facility: 'DEMO-MKT-01', role: 'ENCODER' },
  { email: 'demo.active@example.test', first: 'Maria', middle: 'Cruz', last: 'Santos', status: 'Active', facility: 'DEMO-PSG-01', role: 'PHYSICIAN' },
  { email: 'demo.active2@example.test', first: 'Pedro', middle: 'Lim', last: 'Bautista', status: 'Active', facility: 'DEMO-PRQ-01', role: 'NURSE' },
  { email: 'demo.inactive@example.test', first: 'Carmen', middle: 'Go', last: 'Villanueva', status: 'Inactive', facility: 'DEMO-MKT-01', role: 'PHYSICIAN' },
  { email: 'demo.deactivated@example.test', first: 'Daniel', middle: 'Uy', last: 'Santos', status: 'Deactivated', facility: 'DEMO-PRQ-01', role: 'ENCODER' },
] as const;

type Log = (line: string) => void;

export async function seedDevDemo(db: ClientBase, opts: { userPassword?: string; facilityAdminEmail?: string; log: Log }): Promise<void> {
  const { log } = opts;
  const audit = (action: string, type: string, id: string, after: unknown) =>
    auditOpsChange(db, { script: SCRIPT, action, aggregateType: type, aggregateId: id, before: null, after });
  const one = async <T = { id: string }>(text: string, params: unknown[]) => (await db.query(text, params)).rows[0] as T | undefined;

  await db.query('BEGIN');
  try {
    const svc = await one(`SELECT id FROM participating_services WHERE code = 'WAH4C'`, []);
    if (!svc) throw new Error('participating service WAH4C is missing: run `pnpm db:seed` first');

    const moduleId = new Map<string, string>();
    for (const m of MODULES) {
      let row = await one(`SELECT id FROM modules WHERE code = $1`, [m.code]);
      if (!row) {
        row = await one(`INSERT INTO modules (code, name, service_id) VALUES ($1, $2, $3) RETURNING id`, [m.code, m.name, svc.id]);
        await audit('RegisterModule', 'module', row!.id, m);
        log(`module ${m.code}`);
      }
      moduleId.set(m.code, row!.id);
    }
    for (const [type, codes] of Object.entries(TYPE_MODULES)) {
      for (const code of codes) {
        const added = await db.query(`INSERT INTO facility_type_modules (facility_type, module_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [type, moduleId.get(code)]);
        if (added.rowCount) {
          await audit('SetFacilityTypeModule', 'facility_type_module', moduleId.get(code)!, { facility_type: type, module: code });
          log(`type module ${type}: ${code}`);
        }
      }
    }

    const permId = new Map<string, string>();
    for (const m of MODULES) {
      for (const action of ['VIEW', 'EDIT']) {
        const code = `${m.code}-${action}`;
        let row = await one(`SELECT id FROM permissions WHERE code = $1`, [code]);
        if (!row) {
          row = await one(`INSERT INTO permissions (code, name, action, module_id) VALUES ($1, $2, $3, $4) RETURNING id`, [
            code, `${action === 'VIEW' ? 'View' : 'Edit'} ${m.name}`, action.toLowerCase(), moduleId.get(m.code),
          ]);
          await audit('CreatePermission', 'permission', row!.id, { code });
        }
        permId.set(code, row!.id);
      }
    }

    const roleId = new Map<string, string>();
    for (const r of ROLES) {
      let row = await one(`SELECT id FROM roles WHERE code = $1`, [r.code]);
      if (!row) {
        row = await one(`INSERT INTO roles (code, name, role_scope) VALUES ($1, $2, $3) RETURNING id`, [r.code, r.name, r.scope]);
        await audit('CreateRole', 'role', row!.id, { code: r.code, name: r.name, role_scope: r.scope });
        log(`role ${r.code} (${r.name})`);
      }
      roleId.set(r.code, row!.id);
      for (const p of r.perms) {
        await db.query(`INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [row!.id, permId.get(p)]);
      }
    }

    const facilityId = new Map<string, string>();
    for (const f of FACILITIES) {
      const row = await one(`SELECT id FROM facilities WHERE code = $1`, [f.code]);
      if (!row) throw new Error(`facility ${f.code} is missing: run \`pnpm db:seed:dev-facilities\` first`);
      facilityId.set(f.code, row.id);
      const set = async (codes: string[] | undefined, status: string) => {
        for (const c of codes ?? []) {
          const r = await db.query(
            `INSERT INTO facility_modules (facility_id, module_id, status) VALUES ($1, $2, $3) ON CONFLICT (facility_id, module_id) DO NOTHING RETURNING module_id`,
            [row.id, moduleId.get(c), status],
          );
          if (r.rowCount) await audit('SeedFacilityModule', 'facility_module', moduleId.get(c)!, { facility: f.code, module: c, status });
        }
      };
      await set(f.enabled, 'Enabled');
      await set(f.disabled, 'Disabled');
      await set(f.failed, 'ConfigFailed');
      for (const r of ['PHYSICIAN', 'NURSE', 'ENCODER']) {
        await db.query(
          `INSERT INTO facility_grantable_roles (facility_id, role_id, added_by)
           SELECT $1, $2, id FROM users WHERE email = 'dev-seeder@example.test' ON CONFLICT DO NOTHING`,
          [row.id, roleId.get(r)],
        );
      }
    }

    const passwordHash = opts.userPassword ? await hash(opts.userPassword, { type: 2 }) : null;
    for (const p of PEOPLE) {
      const found = await one(`SELECT id FROM users WHERE email = $1`, [p.email]);
      if (found) {
        // A later run with DEV_SEED_USER_PASSWORD set gives existing demo people (not Pending) a password.
        if (passwordHash && p.status !== 'PendingActivation') {
          const added = await db.query(`INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING`, [found.id, passwordHash]);
          if (added.rowCount) log(`password set for ${p.email}`);
        }
        continue;
      }
      const display = `${p.first} ${p.middle} ${p.last}`;
      const user = (await one(
        `INSERT INTO users (email, display_name, first_name, middle_name, last_name, sex, designation, employer, status, deactivated_at,
                            last_login_at, created_at)
         VALUES ($1, $2, $3, $4, $5, 'Female', 'Demo staff', 'Demo employer', $6::account_status,
                 CASE WHEN $6::account_status = 'Deactivated' THEN now() END,
                 CASE WHEN $6::account_status = 'Inactive' THEN now() - interval '60 days' WHEN $6::account_status = 'Active' THEN now() END,
                 CASE WHEN $6::account_status = 'Inactive' THEN now() - interval '90 days' ELSE now() END)
         RETURNING id`,
        [p.email, display, p.first, p.middle, p.last, p.status],
      ))!;
      await db.query(`INSERT INTO policy_acceptances (user_id, document) VALUES ($1, 'DataPrivacyStatement'), ($1, 'TermsAndConditions')`, [user.id]);
      if (p.status === 'PendingActivation') {
        const { tokenHash } = newSessionToken(); // the token itself is discarded: use "resend" to get a working link
        await db.query(
          `INSERT INTO account_activation_links (user_id, token_hash, sent_to, email_result, expires_at) VALUES ($1, $2, $3, $4, now() + interval '72 hours')`,
          [user.id, tokenHash, p.email, 'link' in p ? p.link : 'Sent'],
        );
      } else if (passwordHash) {
        await db.query(`INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)`, [user.id, passwordHash]);
      }
      const uf = (await one(`INSERT INTO user_facilities (user_id, facility_id) VALUES ($1, $2) RETURNING id`, [user.id, facilityId.get(p.facility)]))!;
      await db.query(
        `INSERT INTO access_assignments (user_facility_id, role_id, granted_by) SELECT $1, $2, id FROM users WHERE email = 'dev-seeder@example.test'`,
        [uf.id, roleId.get(p.role)],
      );
      await audit('SeedDemoUser', 'user', user.id, { email: p.email, status: p.status, facility: p.facility, role: p.role, password_set: !!passwordHash && p.status !== 'PendingActivation' });
      log(`user ${p.email} (${p.status})`);
    }

    await seedRequests(db, opts, facilityId, moduleId, roleId, audit, log);
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

async function seedRequests(
  db: ClientBase,
  opts: { facilityAdminEmail?: string; log: Log },
  facilityId: Map<string, string>,
  moduleId: Map<string, string>,
  roleId: Map<string, string>,
  audit: (action: string, type: string, id: string, after: unknown) => Promise<void>,
  log: Log,
): Promise<void> {
  if (!opts.facilityAdminEmail) {
    log('requests skipped: set DEV_SEED_FACILITY_ADMIN_EMAIL to an existing Facility Admin to add them');
    return;
  }
  const fa = (
    await db.query(
      `SELECT u.id, a.facility_id FROM users u JOIN administrative_assignments a ON a.user_id = u.id AND a.revoked_at IS NULL AND a.scope = 'Facility'
        WHERE u.email = $1`,
      [opts.facilityAdminEmail],
    )
  ).rows[0] as { id: string; facility_id: string } | undefined;
  const reviewer = (await db.query(`SELECT u.id FROM users u JOIN administrative_assignments a ON a.user_id = u.id AND a.revoked_at IS NULL AND a.scope = 'Central' WHERE u.email = 'dev-seeder@example.test'`)).rows[0] as
    | { id: string }
    | undefined;
  if (!fa || !reviewer) {
    log('requests skipped: the Facility Admin (live Facility scope) or the dev-seeder Central account was not found');
    return;
  }
  const already = (await db.query(`SELECT 1 FROM module_change_requests WHERE requested_by = $1 AND reason LIKE 'DEMO:%'`, [fa.id])).rowCount;
  if (already) return;
  const f = fa.facility_id;
  const mods = [...moduleId.values()];
  const states = [
    { status: 'Pending', module: mods[4]!, reason: 'DEMO: please turn on ABTC for our animal bite cases' },
    { status: 'Approved', module: mods[2]!, reason: 'DEMO: we run an NCD clinic every Tuesday' },
    { status: 'Rejected', module: mods[3]!, reason: 'DEMO: maternal care for the new birthing room', note: 'DEMO: the birthing room is not accredited yet' },
  ];
  for (const s of states) {
    const row = (
      await db.query(
        `INSERT INTO module_change_requests (facility_id, module_id, requested_status, approved_status, requested_by, status, reason, reviewed_by, reviewed_at, reviewer_note)
         VALUES ($1, $2, 'Enabled', CASE WHEN $3 = 'Approved' THEN 'Enabled'::availability_status END, $4, $3::request_status, $5,
                 CASE WHEN $3 <> 'Pending' THEN $6::uuid END, CASE WHEN $3 <> 'Pending' THEN now() END, $7)
         RETURNING id`,
        [f, s.module, s.status, fa.id, s.reason, reviewer.id, s.note ?? null],
      )
    ).rows[0] as { id: string };
    await audit('SeedDemoRequest', 'module_change_request', row.id, { status: s.status });
  }
  // One Pending onboarding request (UC-AGA-03 shape).
  const ar = (
    await db.query(`INSERT INTO access_requests (facility_id, request_type, requested_by, reason) VALUES ($1, 'Onboarding', $2, 'DEMO: new nurse starts Monday') RETURNING id`, [f, fa.id])
  ).rows[0] as { id: string };
  await db.query(
    `INSERT INTO access_request_items (request_id, action, proposed_email, proposed_display_name) VALUES ($1, 'CreateUser', 'demo.requested.nurse@example.test', 'Ana Lopez Reyes')`,
    [ar.id],
  );
  await db.query(`INSERT INTO access_request_items (request_id, action, role_id) VALUES ($1, 'AddRole', $2)`, [ar.id, roleId.get('NURSE')]);
  await audit('SeedDemoRequest', 'access_request', ar.id, { status: 'Pending' });
  log(`requests: Pending, Approved, Rejected module requests and a Pending onboarding request at the Facility Admin's facility`);
  void facilityId;
}

async function main(): Promise<void> {
  if (process.env.NEON_BRANCH !== 'dev' || !process.env.DATABASE_URL?.includes('ep-frosty-tree')) {
    throw new Error('Refusing to run: .env is not the Neon dev branch.');
  }
  const userPassword = process.env.DEV_SEED_USER_PASSWORD || undefined;
  if (userPassword && userPassword.length < MIN_PASSWORD_LENGTH) throw new Error(`DEV_SEED_USER_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  const db = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL });
  await db.connect();
  try {
    await seedDevDemo(db, { userPassword, facilityAdminEmail: process.env.DEV_SEED_FACILITY_ADMIN_EMAIL || undefined, log: (l) => console.log(l) });
    console.log('seed-dev-demo done.');
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch((e: Error) => {
    console.error(`seed-dev-demo failed: ${e.message}`);
    process.exit(1);
  });
}
