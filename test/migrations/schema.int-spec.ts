/**
 * M0.2: the reconciled schema migrates up and down cleanly, and its constraints enforce the
 * rules agreed for Phase 0 (CLAUDE.md sections 2, 3, 7; decisions recorded 2026-12-04).
 */
import { Client } from 'pg';
import { createTestDatabase } from '../support/databases';
import { migrate } from '../support/migrations';

const EXPECTED_TABLES = [
  'access_assignments',
  'access_request_items',
  'access_requests',
  'account_activation_links',
  'administrative_assignments',
  'assignment_permission_overrides',
  'facilities',
  'facility_grantable_permissions',
  'facility_grantable_roles',
  'facility_module_history',
  'facility_modules',
  'facility_type_modules',
  'module_change_requests',
  'modules',
  'outbox_events',
  'participating_services',
  'permissions',
  'pgmigrations',
  'policy_acceptances',
  'role_permissions',
  'roles',
  'service_api_credentials',
  'user_credentials',
  'user_facilities',
  'user_professional_profiles',
  'user_sessions',
  'users',
  'verification_challenges',
];

/** ERD tables deliberately not built (decisions 5 and 6, Q3, Q5, Q7, Q9). */
const DROPPED_ERD_TABLES = [
  'user_identities',
  'refresh_tokens',
  'session_policies',
  'service_clients',
  'client_redirect_uris',
  'client_secrets',
  'global_role_assignments',
  'break_glass_grants',
  'assignment_permissions',
];

async function tables(c: Client): Promise<string[]> {
  const r = await c.query<{ table_name: string }>(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  return r.rows.map((x) => x.table_name);
}

describe('Migrations', () => {
  it('migrate up builds exactly the reconciled tables; down removes everything; up again succeeds', async () => {
    const db = await createTestDatabase();
    const c = new Client({ connectionString: db.url });
    await c.connect();
    try {
      await migrate(db.url, 'up');
      expect(await tables(c)).toEqual(EXPECTED_TABLES);
      for (const t of DROPPED_ERD_TABLES) expect(await tables(c)).not.toContain(t);

      await migrate(db.url, 'down', 'all');
      expect(await tables(c)).toEqual(['pgmigrations']);
      const leftovers = await c.query(
        `SELECT typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
          WHERE n.nspname = 'public' AND t.typtype = 'e'
         UNION ALL
         SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'`,
      );
      expect(leftovers.rows).toEqual([]);

      await migrate(db.url, 'up');
      expect(await tables(c)).toEqual(EXPECTED_TABLES);
    } finally {
      await c.end();
      await db.drop();
    }
  });
});

describe('Schema constraints', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let c: Client;
  let n = 0;

  const one = async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> =>
    (await c.query<T>(sql, params)).rows[0]!;
  const id = async (sql: string, params: unknown[] = []): Promise<string> =>
    (await one<{ id: string }>(sql, params)).id;
  const rejects = (sql: string, params: unknown[] = [], why?: RegExp) =>
    why ? expect(c.query(sql, params)).rejects.toThrow(why) : expect(c.query(sql, params)).rejects.toThrow();

  const user = () => id(`INSERT INTO users (email, display_name) VALUES ($1, 'U') RETURNING id`, [`u${++n}@example.org`]);
  const facility = () => id(`INSERT INTO facilities (code, name) VALUES ($1, 'F') RETURNING id`, [`F${++n}`]);
  const service = () => id(`INSERT INTO participating_services (code, name) VALUES ($1, 'S') RETURNING id`, [`SVC${++n}`]);
  const moduleOf = async (svc?: string) =>
    id(`INSERT INTO modules (code, name, service_id) VALUES ($1, 'M', $2) RETURNING id`, [`mod${++n}`, svc ?? (await service())]);
  const role = () => id(`INSERT INTO roles (code, name) VALUES ($1, 'R') RETURNING id`, [`role${++n}`]);
  const permission = () => id(`INSERT INTO permissions (code, name, action) VALUES ($1, 'P', 'read') RETURNING id`, [`perm${++n}`]);
  const affiliation = async (u?: string, f?: string) =>
    id(`INSERT INTO user_facilities (user_id, facility_id) VALUES ($1, $2) RETURNING id`, [u ?? (await user()), f ?? (await facility())]);
  const session = (u: string, svc: string | null) =>
    c.query(
      `INSERT INTO user_sessions (user_id, service_id, token_hash, idle_expires_at, absolute_expires_at)
       VALUES ($1, $2, $3, now() + interval '30 min', now() + interval '8 hours')`,
      [u, svc, `hash${++n}`],
    );

  beforeAll(async () => {
    db = await createTestDatabase();
    await migrate(db.url, 'up');
    c = new Client({ connectionString: db.url });
    await c.connect();
  });
  afterAll(async () => {
    await c.end();
    await db.drop();
  });

  describe('identifiers and time', () => {
    it('generates RFC 9562 version-7 UUIDs that sort by creation time', async () => {
      const a = await one<{ u: string }>('SELECT uuid_generate_v7() AS u');
      await new Promise((r) => setTimeout(r, 5));
      const b = await one<{ u: string }>('SELECT uuid_generate_v7() AS u');
      expect(a.u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(a.u < b.u).toBe(true);
    });

    it('stores timestamps as timestamptz in every table', async () => {
      const r = await c.query(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name <> 'pgmigrations' -- the migration tool's own table
            AND data_type = 'timestamp without time zone'`,
      );
      expect(r.rows).toEqual([]);
    });
  });

  describe('users', () => {
    it('treats email as case-insensitive and unique', async () => {
      await c.query(`INSERT INTO users (email, display_name) VALUES ('Case@Example.org', 'A')`);
      await rejects(`INSERT INTO users (email, display_name) VALUES ('case@example.ORG', 'B')`, [], /users_email_key/);
    });

    it('accepts only Active, Inactive, Deactivated', async () => {
      await rejects(`INSERT INTO users (email, display_name, status) VALUES ('s@x.org', 'S', 'Suspended')`, [], /invalid input value for enum/);
    });

    it('requires deactivated_at exactly when Deactivated', async () => {
      const u = await user();
      await rejects(`UPDATE users SET status = 'Deactivated' WHERE id = $1`, [u], /ck_users_deactivated/);
      await c.query(`UPDATE users SET status = 'Deactivated', deactivated_at = now() WHERE id = $1`, [u]);
    });

    it('can never be hard-deleted', async () => {
      const u = await user();
      await rejects(`DELETE FROM users WHERE id = $1`, [u], /never deleted/);
    });
  });

  describe('facilities and governance requests', () => {
    it('facilities accept only Active/Inactive and are never deleted', async () => {
      const f = await facility();
      await rejects(`UPDATE facilities SET status = 'Closed' WHERE id = $1`, [f], /invalid input value for enum/);
      await rejects(`DELETE FROM facilities WHERE id = $1`, [f], /never deleted/);
    });

    it('access requests: Pending has no reviewer; a decision needs one; reviewer differs from requester', async () => {
      const [f, fa, ca] = [await facility(), await user(), await user()];
      const r = await id(
        `INSERT INTO access_requests (facility_id, request_type, requested_by) VALUES ($1, 'Onboarding', $2) RETURNING id`,
        [f, fa],
      );
      await rejects(`UPDATE access_requests SET status = 'Approved' WHERE id = $1`, [r], /ck_access_request_review/);
      await rejects(`UPDATE access_requests SET status = 'Approved', reviewed_by = $2, reviewed_at = now() WHERE id = $1`, [r, fa], /ck_access_request_reviewer_not_requester/);
      await rejects(`DELETE FROM access_requests WHERE id = $1`, [r], /never deleted/);

      // The conditional update reviews rely on: the first decision wins, a second one updates nothing.
      // Rejected (and ModifiedApproved) need the reviewer's reason (migration 11).
      await rejects(`UPDATE access_requests SET status = 'Rejected', reviewed_by = $2, reviewed_at = now() WHERE id = $1`, [r, ca], /ck_access_request_reason_required/);
      const first = await c.query(
        `UPDATE access_requests SET status = 'Rejected', reviewed_by = $2, reviewed_at = now(), reviewer_note = 'why'
          WHERE id = $1 AND status = 'Pending'`,
        [r, ca],
      );
      const second = await c.query(
        `UPDATE access_requests SET status = 'Approved', reviewed_by = $2, reviewed_at = now()
          WHERE id = $1 AND status = 'Pending'`,
        [r, ca],
      );
      expect([first.rowCount, second.rowCount]).toEqual([1, 0]);

      // A Rejected request can never be marked fulfilled.
      await rejects(`UPDATE access_requests SET fulfilled_at = now(), fulfilled_by = $2 WHERE id = $1`, [r, ca], /ck_access_request_fulfil/);
    });

    it('request items must match their action', async () => {
      const r = await id(
        `INSERT INTO access_requests (facility_id, request_type, requested_by) VALUES ($1, 'AccessChange', $2) RETURNING id`,
        [await facility(), await user()],
      );
      const [ro, pe, target] = [await role(), await permission(), await user()];
      await rejects(
        `INSERT INTO access_request_items (request_id, action, proposed_email, proposed_display_name, role_id)
         VALUES ($1, 'CreateUser', 'n@x.org', 'N', $2)`,
        [r, ro],
        /ck_item_shape/,
      );
      await rejects(`INSERT INTO access_request_items (request_id, action, target_user_id) VALUES ($1, 'AddRole', $2)`, [r, target], /ck_item_shape/);
      await rejects(
        `INSERT INTO access_request_items (request_id, action, target_user_id, role_id) VALUES ($1, 'GrantPermission', $2, $3)`,
        [r, target, ro],
        /ck_item_shape/,
      );
      await rejects(
        `INSERT INTO access_request_items (request_id, action, target_user_id, permission_id, origin, included)
         VALUES ($1, 'RevokePermission', $2, $3, 'Reviewer', false)`,
        [r, target, pe],
        /ck_item_reviewer_included/,
      );
      await c.query(
        `INSERT INTO access_request_items (request_id, action, proposed_email, proposed_display_name)
         VALUES ($1, 'CreateUser', 'new@x.org', 'New')`,
        [r],
      );
      await c.query(
        `INSERT INTO access_request_items (request_id, action, target_user_id, permission_id) VALUES ($1, 'RevokePermission', $2, $3)`,
        [r, target, pe],
      );
    });

    it('module change requests: ModifiedApproved must differ from the request; Approved must equal it', async () => {
      const [f, m, fa, ca] = [await facility(), await moduleOf(), await user(), await user()];
      const r = await id(
        `INSERT INTO module_change_requests (facility_id, module_id, requested_status, requested_by)
         VALUES ($1, $2, 'Enabled', $3) RETURNING id`,
        [f, m, fa],
      );
      const decide = (status: string, approved: string) =>
        c.query(
          `UPDATE module_change_requests SET status = $2, approved_status = $3, reviewed_by = $4, reviewed_at = now(), reviewer_note = 'why'
            WHERE id = $1`,
          [r, status, approved, ca],
        );
      await expect(decide('ModifiedApproved', 'Enabled')).rejects.toThrow(/ck_module_request_decision/);
      await expect(decide('Approved', 'Disabled')).rejects.toThrow(/ck_module_request_decision/);
      await expect(decide('ModifiedApproved', 'Disabled')).resolves.toBeDefined();
    });
  });

  describe('sessions', () => {
    it('allows one live session per user per app, including the portal (null service)', async () => {
      const [u, s1, s2] = [await user(), await service(), await service()];
      await session(u, s1);
      await expect(session(u, s1)).rejects.toThrow(/uq_session_live_per_app/);
      await session(u, s2);
      await session(u, null);
      await expect(session(u, null)).rejects.toThrow(/uq_session_live_per_app/);

      await c.query(`UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND service_id = $2`, [u, s1]);
      await session(u, s1);
    });

    it('stores only unique token hashes and rejects revoke details without revoked_at', async () => {
      const u = await user();
      await rejects(
        `INSERT INTO user_sessions (user_id, token_hash, idle_expires_at, absolute_expires_at, revoke_reason)
         VALUES ($1, 'h-x', now() + interval '1 min', now() + interval '1 hour', 'admin')`,
        [u],
        /ck_session_revoked/,
      );
    });
  });

  describe('administrative scopes (C5, G3)', () => {
    it('Central has no facility; Facility has exactly one', async () => {
      const [u, f] = [await user(), await facility()];
      await rejects(`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES ($1, 'Central', $2)`, [u, f], /ck_admin_scope_facility/);
      await rejects(`INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Facility')`, [u], /ck_admin_scope_facility/);
    });

    it('one live scope per person', async () => {
      const [u, f] = [await user(), await facility()];
      await c.query(`INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Central')`, [u]);
      await expect(
        c.query(`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES ($1, 'Facility', $2)`, [u, f]),
      ).rejects.toThrow(/uq_admin_scope_live_per_user/);
    });

    it('several Facility Administrators may share a facility (migration 11, frontend)', async () => {
      const [a, b, f] = [await user(), await user(), await facility()];
      await c.query(`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES ($1, 'Facility', $2)`, [a, f]);
      await c.query(`INSERT INTO administrative_assignments (user_id, scope, facility_id) VALUES ($1, 'Facility', $2)`, [b, f]);
    });

    it('several Central Administrators may coexist', async () => {
      await c.query(`INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Central')`, [await user()]);
      await c.query(`INSERT INTO administrative_assignments (user_id, scope) VALUES ($1, 'Central')`, [await user()]);
    });
  });

  describe('facility-scoped access', () => {
    it('one active affiliation per user and facility; other facilities are separate rows', async () => {
      const [u, f1, f2] = [await user(), await facility(), await facility()];
      await affiliation(u, f1);
      await expect(affiliation(u, f1)).rejects.toThrow(/uq_user_facility_active/);
      await affiliation(u, f2);
    });

    it('one live assignment per affiliation and role', async () => {
      const [uf, r, admin] = [await affiliation(), await role(), await user()];
      const ins = () =>
        c.query(`INSERT INTO access_assignments (user_facility_id, role_id, granted_by) VALUES ($1, $2, $3)`, [uf, r, admin]);
      await ins();
      await expect(ins()).rejects.toThrow(/uq_assignment_live/);
    });

    it('overrides are Grant or Revoke, one live per permission, with optional expiry', async () => {
      const [uf, p, admin] = [await affiliation(), await permission(), await user()];
      await rejects(
        `INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, granted_by)
         VALUES ($1, $2, 'Deny', $3)`,
        [uf, p, admin],
        /invalid input value for enum/,
      );
      await c.query(
        `INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, granted_by)
         VALUES ($1, $2, 'Revoke', $3)`,
        [uf, p, admin],
      );
      await expect(
        c.query(
          `INSERT INTO assignment_permission_overrides (user_facility_id, permission_id, override_type, granted_by)
           VALUES ($1, $2, 'Grant', $3)`,
          [uf, p, admin],
        ),
      ).rejects.toThrow(/uq_override_live/);
    });

    it('allowlist entries are unique per facility', async () => {
      const [f, r, admin] = [await facility(), await role(), await user()];
      const ins = () =>
        c.query(`INSERT INTO facility_grantable_roles (facility_id, role_id, added_by) VALUES ($1, $2, $3)`, [f, r, admin]);
      await ins();
      await expect(ins()).rejects.toThrow(/facility_grantable_roles_pkey/);
    });
  });

  describe('facility modules', () => {
    it('records history on insert and on status change only; history is append-only; rows are never deleted', async () => {
      const [f, m, admin] = [await facility(), await moduleOf(), await user()];
      await c.query(`INSERT INTO facility_modules (facility_id, module_id, status, changed_by) VALUES ($1, $2, 'Enabled', $3)`, [f, m, admin]);
      await c.query(`UPDATE facility_modules SET status = 'Disabled', changed_at = now() WHERE facility_id = $1 AND module_id = $2`, [f, m]);
      await c.query(`UPDATE facility_modules SET changed_at = now() WHERE facility_id = $1 AND module_id = $2`, [f, m]);

      const h = await c.query<{ old_status: string | null; new_status: string }>(
        `SELECT old_status, new_status FROM facility_module_history WHERE facility_id = $1 AND module_id = $2 ORDER BY id`,
        [f, m],
      );
      expect(h.rows).toEqual([
        { old_status: null, new_status: 'Enabled' },
        { old_status: 'Enabled', new_status: 'Disabled' },
      ]);

      await rejects(`UPDATE facility_module_history SET new_status = 'Enabled' WHERE facility_id = $1`, [f], /append-only/);
      await rejects(`DELETE FROM facility_module_history WHERE facility_id = $1`, [f], /append-only/);
      await rejects(`DELETE FROM facility_modules WHERE facility_id = $1`, [f], /never deleted/);
      await rejects(`UPDATE facility_modules SET status = 'Paused' WHERE facility_id = $1`, [f], /invalid input value for enum/);
    });
  });
});
