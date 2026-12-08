/**
 * DEV ONLY. Sample data for the client presentation (9 Dec 2026), on the Neon dev branch (the
 * database the Render deployment uses). Refuses to run anywhere else. Idempotent: adds what is
 * missing, never deletes.
 *
 *   pnpm db:seed:presentation          # roles, permissions, modules at 4 facilities, employees
 *   pnpm db:seed:presentation-admins   # run by the project owner: Super Admin, Facility Admins,
 *                                      # sign-in passwords for every presentation account, requests
 *
 * Step 1 creates no administrator and sets no password. Step 2 creates the administrator accounts
 * and gives every presentation account (not Pending Activation) the shared demo password from
 * PRESENTATION_PASSWORD; it is hashed with argon2id and never printed or committed.
 *
 * Administrators are @wah.admin.com, employees @wah.com; all are fictional. No email is sent: activation links go to the
 * logging stub (no email provider is configured). Every change is audited through the outbox
 * (System actor, source ops:seed-presentation).
 */
import { hash } from 'argon2';
import { Client, type ClientBase } from 'pg';
import { MIN_PASSWORD_LENGTH } from '../../src/common/auth/password-policy';
import { newSessionToken } from '../../src/common/auth/session-token';
import { auditOpsChange } from './outbox';

const SCRIPT = 'seed-presentation';
/** Administrators are @wah.admin.com; facility employees are @wah.com (owner, 9 Dec 2026). */
const ADMIN_DOMAIN = 'wah.admin.com';
const EMPLOYEE_DOMAIN = 'wah.com';

/** Global roles from the client's data-fields matrix. SUPERVISORY / ADMINISTRATOR already exist on dev. */
const ROLES = [
  { code: 'SUPERVISORY', name: 'Super Admin', scope: 'Central' },
  { code: 'ADMINISTRATOR', name: 'Facility Admin', scope: 'Facility' },
  { code: 'PHYSICIAN', name: 'Physician', scope: 'Service' },
  { code: 'NURSE', name: 'Nurse', scope: 'Service' },
  { code: 'DENTIST', name: 'Dentist', scope: 'Service' },
  { code: 'MEDTECH', name: 'Medical Technologist', scope: 'Service' },
  { code: 'PHARMACIST', name: 'Pharmacy', scope: 'Service' },
  { code: 'ENCODER', name: 'Encoder', scope: 'Service' },
  { code: 'MHO', name: 'Medical Health Officer', scope: 'Service' },
] as const;
type RoleCode = (typeof ROLES)[number]['code'];
const EMPLOYEE_ROLES: RoleCode[] = ['PHYSICIAN', 'NURSE', 'DENTIST', 'MEDTECH', 'PHARMACIST', 'ENCODER', 'MHO'];

/** Permissions over the 15 WAH4C modules (`module:action`, the API's code format). */
const PERMISSIONS: { code: string; name: string; module: string }[] = [
  ['patient:view', 'View patient records', 'patient'],
  ['patient:create', 'Register patients', 'patient'],
  ['patient:edit', 'Edit patient records', 'patient'],
  ['appointments:view', 'View appointments', 'appointments'],
  ['appointments:manage', 'Book and manage appointments', 'appointments'],
  ['general-consultation:view', 'View consultations and final diagnosis', 'general-consultation'],
  ['general-consultation:edit', 'Record consultations', 'general-consultation'],
  ['dental-consultation:view', 'View dental consultations', 'dental-consultation'],
  ['dental-consultation:edit', 'Record dental consultations', 'dental-consultation'],
  ['laboratory:view', 'View laboratory results', 'laboratory'],
  ['laboratory:encode', 'Encode laboratory results', 'laboratory'],
  ['prescriptions:view', 'View prescriptions', 'prescriptions'],
  ['prescriptions:create', 'Write prescriptions', 'prescriptions'],
  ['pharmacy:dispense', 'Dispense medicine', 'pharmacy'],
  ['philhealth:submit', 'Submit PhilHealth claims', 'philhealth'],
  ['referrals:view', 'View referrals', 'referrals'],
  ['referrals:create', 'Create referrals', 'referrals'],
  ['record-access:view', 'View record access history', 'record-access'],
  ['reference:view', 'View reference data', 'reference'],
  ['facility-settings:manage', 'Manage facility settings', 'facility-settings'],
  ['portal:access', 'Use the patient portal tools', 'portal'],
  ['profile:edit', 'Edit own professional profile', 'profile'],
  ['ai:assist', 'Use AI assistance', 'ai'],
].map(([code, name, module]) => ({ code: code!, name: name!, module: module! }));

/** Role -> permissions, following the client's matrix (section 7 of the data-fields document). */
const ROLE_PERMISSIONS: Record<RoleCode, string[]> = {
  SUPERVISORY: [],
  ADMINISTRATOR: ['facility-settings:manage', 'record-access:view', 'reference:view'],
  PHYSICIAN: [
    'patient:view', 'general-consultation:view', 'general-consultation:edit', 'prescriptions:view', 'prescriptions:create',
    'referrals:view', 'referrals:create', 'laboratory:view', 'appointments:view', 'ai:assist', 'profile:edit',
  ],
  NURSE: [
    'patient:view', 'patient:create', 'patient:edit', 'general-consultation:view', 'philhealth:submit',
    'appointments:view', 'appointments:manage', 'profile:edit',
  ],
  DENTIST: ['patient:view', 'dental-consultation:view', 'dental-consultation:edit', 'prescriptions:create', 'profile:edit'],
  MEDTECH: ['patient:view', 'laboratory:view', 'laboratory:encode', 'general-consultation:view', 'profile:edit'],
  PHARMACIST: ['patient:view', 'pharmacy:dispense', 'prescriptions:view', 'general-consultation:view', 'profile:edit'],
  ENCODER: ['patient:view', 'patient:create', 'patient:edit', 'philhealth:submit', 'appointments:manage'],
  MHO: [
    'patient:view', 'general-consultation:view', 'general-consultation:edit', 'referrals:view', 'referrals:create',
    'record-access:view', 'reference:view', 'profile:edit',
  ],
};

const ALL_MODULES = [
  'appointments', 'dental-consultation', 'facility-settings', 'general-consultation', 'laboratory', 'patient', 'pharmacy',
  'philhealth', 'portal', 'prescriptions', 'profile', 'record-access', 'reference', 'referrals', 'ai',
];
/** Four fictional Metro Manila demo facilities and their module states (a few off, one failed setup). */
const FACILITIES: { code: string; disabled?: string[]; failed?: string[]; off?: string[] }[] = [
  { code: 'DEMO-MNL-01' },
  { code: 'DEMO-QZN-01', disabled: ['ai'] },
  { code: 'DEMO-MKT-01', disabled: ['dental-consultation'], off: ['pharmacy'] },
  { code: 'DEMO-PRQ-01', failed: ['portal'] },
];

type Status = 'Active' | 'Inactive' | 'Deactivated' | 'PendingActivation';
interface Person { local: string; first: string; middle: string; last: string; sex: 'Female' | 'Male'; facility: string; role: RoleCode; status: Status; designation: string }
const p = (local: string, first: string, middle: string, last: string, sex: 'Female' | 'Male', facility: string, role: RoleCode, designation: string, status: Status = 'Active'): Person =>
  ({ local, first, middle, last, sex, facility, role, status, designation });

const EMPLOYEES: Person[] = [
  p('jose.rizal.santos', 'Jose', 'Rizal', 'Santos', 'Male', 'DEMO-MNL-01', 'MHO', 'Municipal Health Officer'),
  p('maria.clara.delacruz', 'Maria Clara', 'Reyes', 'Dela Cruz', 'Female', 'DEMO-MNL-01', 'PHYSICIAN', 'Resident Physician'),
  p('ana.mae.bautista', 'Ana Mae', 'Lopez', 'Bautista', 'Female', 'DEMO-MNL-01', 'NURSE', 'Public Health Nurse'),
  p('ramon.villanueva', 'Ramon', 'Garcia', 'Villanueva', 'Male', 'DEMO-MNL-01', 'MEDTECH', 'Medical Technologist I'),
  p('liza.mendoza', 'Liza', 'Torres', 'Mendoza', 'Female', 'DEMO-MNL-01', 'ENCODER', 'Data Encoder', 'PendingActivation'),
  p('paolo.aquino', 'Paolo', 'Ramos', 'Aquino', 'Male', 'DEMO-QZN-01', 'PHYSICIAN', 'Attending Physician'),
  p('kristine.navarro', 'Kristine', 'Castro', 'Navarro', 'Female', 'DEMO-QZN-01', 'DENTIST', 'Dentist II'),
  p('jerome.pascual', 'Jerome', 'Flores', 'Pascual', 'Male', 'DEMO-QZN-01', 'PHARMACIST', 'Pharmacist'),
  p('grace.manalo', 'Grace', 'Domingo', 'Manalo', 'Female', 'DEMO-QZN-01', 'NURSE', 'Nurse II', 'Inactive'),
  p('rhea.salazar', 'Rhea', 'Lim', 'Salazar', 'Female', 'DEMO-MKT-01', 'NURSE', 'Midwife-Nurse'),
  p('antonio.lacson', 'Antonio', 'Cruz', 'Lacson', 'Male', 'DEMO-MKT-01', 'PHYSICIAN', 'Obstetrician'),
  p('joy.fernandez', 'Joy', 'Santiago', 'Fernandez', 'Female', 'DEMO-MKT-01', 'ENCODER', 'PhilHealth Encoder'),
  p('mark.gonzales', 'Mark', 'Rivera', 'Gonzales', 'Male', 'DEMO-MKT-01', 'MEDTECH', 'Medical Technologist', 'Deactivated'),
  p('carla.dizon', 'Carla', 'Mercado', 'Dizon', 'Female', 'DEMO-PRQ-01', 'PHYSICIAN', 'OPD Physician'),
  p('noel.tolentino', 'Noel', 'Bernardo', 'Tolentino', 'Male', 'DEMO-PRQ-01', 'NURSE', 'OPD Nurse'),
  p('bea.ocampo', 'Bea', 'Valdez', 'Ocampo', 'Female', 'DEMO-PRQ-01', 'PHARMACIST', 'Hospital Pharmacist'),
  p('rafael.cortez', 'Rafael', 'Ignacio', 'Cortez', 'Male', 'DEMO-PRQ-01', 'ENCODER', 'Records Encoder', 'PendingActivation'),
];

const SUPER_ADMIN = { local: 'superadmin', first: 'Teresa', middle: 'Magbanua', last: 'Alcantara', sex: 'Female' as const, designation: 'WAH Super Administrator' };
const FACILITY_ADMINS = [
  { local: 'admin.manila', first: 'Eduardo', middle: 'Pineda', last: 'Soriano', sex: 'Male' as const, facility: 'DEMO-MNL-01' },
  { local: 'admin.quezoncity', first: 'Rosalinda', middle: 'Abad', last: 'Javier', sex: 'Female' as const, facility: 'DEMO-QZN-01' },
  { local: 'admin.makati', first: 'Victor', middle: 'Samson', last: 'Robles', sex: 'Male' as const, facility: 'DEMO-MKT-01' },
  { local: 'admin.paranaque', first: 'Melissa', middle: 'Tan', last: 'Agustin', sex: 'Female' as const, facility: 'DEMO-PRQ-01' },
];

const isAdmin = (local: string) => local === SUPER_ADMIN.local || FACILITY_ADMINS.some((a) => a.local === local);
const email = (local: string) => `${local}@${isAdmin(local) ? ADMIN_DOMAIN : EMPLOYEE_DOMAIN}`;
/** Every presentation account's address (the only accounts this script touches). */
const ALL_EMAILS = [...EMPLOYEES.map((e) => e.local), SUPER_ADMIN.local, ...FACILITY_ADMINS.map((a) => a.local)].map(email);
type Log = (line: string) => void;

function helpers(db: ClientBase) {
  const one = async <T = { id: string }>(text: string, params: unknown[] = []) => (await db.query(text, params)).rows[0] as T | undefined;
  const audit = (action: string, type: string, id: string, after: unknown) =>
    auditOpsChange(db, { script: SCRIPT, action, aggregateType: type, aggregateId: id, before: null, after });
  const ids = async (table: 'roles' | 'permissions' | 'modules' | 'facilities', codes: readonly string[]) => {
    const rows = (await db.query(`SELECT id, code FROM ${table} WHERE code = ANY($1)`, [codes])).rows as { id: string; code: string }[];
    const m = new Map(rows.map((r) => [r.code, r.id]));
    const missing = codes.filter((c) => !m.has(c));
    if (missing.length) throw new Error(`${table} missing: ${missing.join(', ')}`);
    return m;
  };
  /** Creates a person (with DPS/TAC accepted) if missing; returns their id. */
  const person = async (x: { local: string; first: string; middle: string; last: string; sex: string; designation: string; status: Status }, log: Log) => {
    const found = await one(`SELECT id FROM users WHERE email = $1`, [email(x.local)]);
    if (found) return { id: found.id, created: false };
    const u = (await one(
      `INSERT INTO users (email, display_name, first_name, middle_name, last_name, sex, designation, employer, status, deactivated_at, last_login_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'Local Government Unit (sample)', $8::account_status,
               CASE WHEN $8::account_status = 'Deactivated' THEN now() END,
               CASE WHEN $8::account_status = 'Inactive' THEN now() - interval '60 days' WHEN $8::account_status = 'Active' THEN now() - interval '1 day' END)
       RETURNING id`,
      [email(x.local), `${x.first} ${x.middle} ${x.last}`, x.first, x.middle, x.last, x.sex, x.designation, x.status],
    ))!;
    await db.query(`INSERT INTO policy_acceptances (user_id, document) VALUES ($1, 'DataPrivacyStatement'), ($1, 'TermsAndConditions')`, [u.id]);
    if (x.status === 'PendingActivation') {
      const { tokenHash } = newSessionToken(); // token discarded: use "Resend activation" in the portal
      await db.query(
        `INSERT INTO account_activation_links (user_id, token_hash, sent_to, email_result, expires_at) VALUES ($1, $2, $3, 'Sent', now() + interval '72 hours')`,
        [u.id, tokenHash, email(x.local)],
      );
    }
    await audit('SeedPresentationUser', 'user', u.id, { email: email(x.local), status: x.status });
    log(`user ${email(x.local)} (${x.status})`);
    return { id: u.id, created: true };
  };
  /** Affiliates a person with a facility and gives them a role there, if missing. */
  const affiliate = async (userId: string, facilityId: string, roleId: string, grantedBy: string) => {
    let uf = await one(`SELECT id FROM user_facilities WHERE user_id = $1 AND facility_id = $2 AND status = 'Active'`, [userId, facilityId]);
    uf ??= await one(`INSERT INTO user_facilities (user_id, facility_id, started_by) VALUES ($1, $2, $3) RETURNING id`, [userId, facilityId, grantedBy]);
    const has = await one(`SELECT id FROM access_assignments WHERE user_facility_id = $1 AND role_id = $2 AND revoked_at IS NULL`, [uf!.id, roleId]);
    if (!has) await db.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf!.id, roleId, grantedBy]);
  };
  return { one, audit, ids, person, affiliate };
}

async function inTransaction<T>(db: ClientBase, fn: () => Promise<T>): Promise<T> {
  await db.query('BEGIN');
  try {
    const r = await fn();
    await db.query('COMMIT');
    return r;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  }
}

/** Step 1: catalog, module states, allowlists and employees. No administrators, no passwords. */
export async function seedPresentation(db: ClientBase, log: Log): Promise<void> {
  const h = helpers(db);
  await inTransaction(db, async () => {
    const seeder = await h.one(`SELECT u.id FROM users u JOIN administrative_assignments a ON a.user_id = u.id AND a.scope = 'Central' AND a.revoked_at IS NULL WHERE u.email = 'dev-seeder@example.test'`);
    if (!seeder) throw new Error('the dev-seeder@example.test Central account is missing (it records who granted the sample access)');
    const modules = await h.ids('modules', ALL_MODULES);
    const facilities = await h.ids('facilities', FACILITIES.map((f) => f.code));

    for (const r of ROLES) {
      if (!(await h.one(`SELECT id FROM roles WHERE code = $1`, [r.code]))) {
        const row = (await h.one(`INSERT INTO roles (code, name, role_scope) VALUES ($1, $2, $3) RETURNING id`, [r.code, r.name, r.scope]))!;
        await h.audit('CreateRole', 'role', row.id, r);
        log(`role ${r.code} (${r.name})`);
      }
    }
    for (const x of PERMISSIONS) {
      if (!(await h.one(`SELECT id FROM permissions WHERE code = $1`, [x.code]))) {
        const action = x.code.split(':')[1]!;
        const row = (await h.one(`INSERT INTO permissions (code, name, action, module_id) VALUES ($1, $2, $3, $4) RETURNING id`, [x.code, x.name, action, modules.get(x.module)]))!;
        await h.audit('CreatePermission', 'permission', row.id, { code: x.code });
      }
    }
    const roles = await h.ids('roles', ROLES.map((r) => r.code));
    const perms = await h.ids('permissions', PERMISSIONS.map((x) => x.code));
    for (const [role, list] of Object.entries(ROLE_PERMISSIONS)) {
      for (const code of list) {
        await db.query(`INSERT INTO role_permissions (role_id, permission_id, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [roles.get(role), perms.get(code), seeder.id]);
      }
    }
    log(`${ROLES.length} roles and ${PERMISSIONS.length} permissions in place`);

    for (const f of FACILITIES) {
      const fid = facilities.get(f.code)!;
      for (const m of ALL_MODULES) {
        if (f.off?.includes(m)) continue;
        const status = f.disabled?.includes(m) ? 'Disabled' : f.failed?.includes(m) ? 'ConfigFailed' : 'Enabled';
        const r = await db.query(
          `INSERT INTO facility_modules (facility_id, module_id, status, changed_by) VALUES ($1, $2, $3, $4) ON CONFLICT (facility_id, module_id) DO NOTHING`,
          [fid, modules.get(m), status, seeder.id],
        );
        if (r.rowCount) await h.audit('SeedFacilityModule', 'facility_module', modules.get(m)!, { facility: f.code, module: m, status });
      }
      // What each Facility Admin may grant (decision 14): the employee roles and their permissions.
      for (const r of EMPLOYEE_ROLES) {
        await db.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [fid, roles.get(r), seeder.id]);
      }
      for (const code of new Set(EMPLOYEE_ROLES.flatMap((r) => ROLE_PERMISSIONS[r]))) {
        await db.query(`INSERT INTO facility_grantable_permissions (facility_id, permission_id, added_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [fid, perms.get(code), seeder.id]);
      }
    }
    log(`module states and grantable lists at ${FACILITIES.map((f) => f.code).join(', ')}`);

    // Employees first seeded as @wah.admin.com move to @wah.com (owner's correction, 9 Dec 2026).
    for (const e of EMPLOYEES) {
      const old = `${e.local}@${ADMIN_DOMAIN}`;
      const moved = await h.one(`UPDATE users SET email = $2, updated_at = now() WHERE email = $1 RETURNING id`, [old, email(e.local)]);
      if (moved) {
        await db.query(`UPDATE account_activation_links SET sent_to = $2 WHERE user_id = $1 AND sent_to = $3`, [moved.id, email(e.local), old]);
        await db.query(`UPDATE access_request_items SET proposed_email = $2 WHERE proposed_email = $1`, [old, email(e.local)]);
        await h.audit('ChangePresentationEmail', 'user', moved.id, { from: old, to: email(e.local) });
        log(`email ${old} -> ${email(e.local)}`);
      }
    }
    const oldRequested = `josefina.ramos@${ADMIN_DOMAIN}`;
    await db.query(`UPDATE access_request_items SET proposed_email = $2 WHERE proposed_email = $1`, [oldRequested, email('josefina.ramos')]);

    for (const e of EMPLOYEES) {
      const { id } = await h.person(e, log);
      await h.affiliate(id, facilities.get(e.facility)!, roles.get(e.role)!, seeder.id);
    }
  });
}

/**
 * Step 2 (run by the project owner): the Super Admin and one Facility Admin per facility, the shared
 * demo password for every presentation account that can sign in, and sample requests.
 */
export async function seedPresentationAdmins(db: ClientBase, password: string, log: Log): Promise<void> {
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`PRESENTATION_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  const passwordHash = await hash(password, { type: 2 });
  const h = helpers(db);
  await inTransaction(db, async () => {
    const facilities = await h.ids('facilities', FACILITIES.map((f) => f.code));
    const roles = await h.ids('roles', ROLES.map((r) => r.code));
    const modules = await h.ids('modules', ALL_MODULES);

    const sa = await h.person({ ...SUPER_ADMIN, status: 'Active' }, log);
    if (!(await h.one(`SELECT id FROM administrative_assignments WHERE user_id = $1 AND revoked_at IS NULL`, [sa.id]))) {
      const a = (await h.one(`INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Central') RETURNING id`, [sa.id]))!;
      await h.audit('GrantAdminScope', 'administrative_assignment', a.id, { email: email(SUPER_ADMIN.local), scope: 'Central' });
    }
    const fa = new Map<string, string>();
    for (const x of FACILITY_ADMINS) {
      const { id } = await h.person({ ...x, designation: 'Facility Administrator', status: 'Active' }, log);
      fa.set(x.facility, id);
      const fid = facilities.get(x.facility)!;
      if (!(await h.one(`SELECT id FROM administrative_assignments WHERE user_id = $1 AND revoked_at IS NULL`, [id]))) {
        const a = (await h.one(`INSERT INTO administrative_assignments (user_id, scope, facility_id, granted_by) VALUES ($1, 'Facility', $2, $3) RETURNING id`, [id, fid, sa.id]))!;
        await h.audit('GrantAdminScope', 'administrative_assignment', a.id, { email: email(x.local), scope: 'Facility', facility: x.facility });
      }
      await h.affiliate(id, fid, roles.get('ADMINISTRATOR')!, sa.id);
    }

    // The shared demo password for every presentation account that can sign in (never Pending Activation).
    const people = (await db.query(`SELECT id FROM users WHERE email = ANY($1) AND status <> 'PendingActivation'`, [ALL_EMAILS])).rows as { id: string }[];
    for (const u of people) {
      await db.query(
        `INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, password_changed_at = now(), failed_attempts = 0, locked_until = NULL, lockout_count = 0`,
        [u.id, passwordHash],
      );
    }
    log(`demo password set for ${people.length} accounts`);

    // Sample requests, once: module changes (Pending, Approved, Rejected), an onboarding and an access change (Pending).
    const already = await h.one(`SELECT id FROM module_change_requests WHERE reason LIKE 'Sample:%'`);
    if (already) return log('sample requests already in place');
    const req = async (facility: string, module: string, requested: string, status: string, reason: string, note: string | null) => {
      const row = (await h.one(
        `INSERT INTO module_change_requests (facility_id, module_id, requested_status, approved_status, requested_by, status, reason, reviewed_by, reviewed_at, reviewer_note)
         VALUES ($1, $2, $3::availability_status, CASE WHEN $5 = 'Approved' THEN $3::availability_status END, $4, $5::request_status, $6,
                 CASE WHEN $5 <> 'Pending' THEN $7::uuid END, CASE WHEN $5 <> 'Pending' THEN now() END, $8)
         RETURNING id`,
        [facilities.get(facility), modules.get(module), requested, fa.get(facility), status, reason, sa.id, note],
      ))!;
      await h.audit('SeedPresentationRequest', 'module_change_request', row.id, { facility, module, status });
    };
    await req('DEMO-MKT-01', 'pharmacy', 'Enabled', 'Pending', 'Sample: we opened an in-house pharmacy this month', null);
    await req('DEMO-QZN-01', 'ai', 'Enabled', 'Approved', 'Sample: our physicians want AI-assisted triage', 'Sample: approved for a 3-month pilot');
    await req('DEMO-MKT-01', 'dental-consultation', 'Enabled', 'Rejected', 'Sample: a visiting dentist comes twice a month', 'Sample: no licensed dentist on staff yet');

    const onboarding = (await h.one(
      `INSERT INTO access_requests (facility_id, request_type, requested_by, reason) VALUES ($1, 'Onboarding', $2, 'Sample: new nurse starts on Monday') RETURNING id`,
      [facilities.get('DEMO-MNL-01'), fa.get('DEMO-MNL-01')],
    ))!;
    await db.query(`INSERT INTO access_request_items (request_id, action, proposed_email, proposed_display_name) VALUES ($1, 'CreateUser', $2, 'Josefina Aguilar Ramos')`, [onboarding.id, email('josefina.ramos')]);
    await db.query(`INSERT INTO access_request_items (request_id, action, role_id) VALUES ($1, 'AddRole', $2)`, [onboarding.id, roles.get('NURSE')]);
    await h.audit('SeedPresentationRequest', 'access_request', onboarding.id, { type: 'Onboarding', status: 'Pending' });

    const target = await h.one(`SELECT id FROM users WHERE email = $1`, [email('paolo.aquino')]);
    if (target) {
      const change = (await h.one(
        `INSERT INTO access_requests (facility_id, request_type, requested_by, reason) VALUES ($1, 'AccessChange', $2, 'Sample: Dr. Aquino also covers the MHO duties') RETURNING id`,
        [facilities.get('DEMO-QZN-01'), fa.get('DEMO-QZN-01')],
      ))!;
      await db.query(`INSERT INTO access_request_items (request_id, action, target_user_id, role_id) VALUES ($1, 'AddRole', $2, $3)`, [change.id, target.id, roles.get('MHO')]);
      await h.audit('SeedPresentationRequest', 'access_request', change.id, { type: 'AccessChange', status: 'Pending' });
    }
    log('sample requests: module changes (Pending, Approved, Rejected), one onboarding and one access change (Pending)');
  });
}

async function main(): Promise<void> {
  if (process.env.NEON_BRANCH !== 'dev' || !process.env.DATABASE_URL?.includes('ep-frosty-tree')) {
    throw new Error('Refusing to run: .env is not the Neon dev branch.');
  }
  const db = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL });
  await db.connect();
  try {
    if (process.argv.includes('--admins')) {
      const password = process.env.PRESENTATION_PASSWORD;
      if (!password) throw new Error('Set PRESENTATION_PASSWORD in .env first (at least 12 characters; it is never printed).');
      await seedPresentationAdmins(db, password, (l) => console.log(l));
    } else {
      await seedPresentation(db, (l) => console.log(l));
    }
    console.log('seed-presentation done.');
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch((e: Error) => {
    console.error(`seed-presentation failed: ${e.message}`);
    process.exit(1);
  });
}
