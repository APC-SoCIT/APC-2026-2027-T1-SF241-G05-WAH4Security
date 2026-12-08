/**
 * The presentation seed (scripts/db/seed-presentation.ts) on a throwaway database: step 1 creates
 * no administrator and no password; step 2 (the owner's command) does, and an employee can then
 * . Both steps are idempotent.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCatalog, seedCatalog } from '../../scripts/db/seed-catalog';
import { seedPresentation, seedPresentationAdmins } from '../../scripts/db/seed-presentation';
import { AuthenticationService } from '../../src/ass/acm/authentication.service';
import { OwnSessionService } from '../../src/ass/acm/own-session.service';
import { issueServiceCredential } from '../../src/common/auth/service-credentials';
import { DATABASE } from '../../src/common/database/database';
import { type Harness, startHarness } from '../support/use-case-harness';

const FACILITIES = ['DEMO-MNL-01', 'DEMO-QZN-01', 'DEMO-MKT-01', 'DEMO-PRQ-01'];
const PASSWORD = 'a presentation passphrase';

describe('seed-presentation (integration)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness();
    await seedCatalog(h.pg, parseCatalog(JSON.parse(readFileSync(join(__dirname, '../../seeds/catalog.json'), 'utf8'))));
    for (const code of FACILITIES) await h.pg.query(`INSERT INTO facilities (code, name, wah_group) VALUES ($1, $2, 'WAH4C')`, [code, `Sample ${code}`]);
    await h.fx.scope(await h.fx.user({ email: 'dev-seeder@example.test' }), 'Central');
    for (const code of ['SUPERVISORY', 'ADMINISTRATOR', 'PHYSICIAN']) await h.fx.role(code); // existing dev roles are reused
  });
  afterAll(() => h.close());

  const count = async (sql: string) => (await h.pg.query(sql)).rows[0].n as number;
  const admins = () => count(`SELECT count(*)::int AS n FROM administrative_assignments`);
  const ours = (extra = '') => count(`SELECT count(*)::int AS n FROM users u ${extra} WHERE u.email LIKE '%@wah.admin.com' OR u.email LIKE '%@wah.com'`);

  it('step 1: roles, permissions, modules and employees, but no administrator and no password, idempotently', async () => {
    const before = await admins();
    const early = await h.fx.user({ email: 'paolo.aquino@wah.admin.com', password: false }); // seeded before the owner's @wah.com correction
    const lines: string[] = [];
    await seedPresentation(h.pg, (l) => lines.push(l));
    await seedPresentation(h.pg, (l) => lines.push(l));
    expect(await admins()).toBe(before);
    expect(await ours()).toBe(17);
    expect(await count(`SELECT count(*)::int AS n FROM users WHERE email LIKE '%@wah.com'`)).toBe(17); // employees are @wah.com
    expect((await h.pg.query(`SELECT email FROM users WHERE id = $1`, [early])).rows[0].email).toBe('paolo.aquino@wah.com');
    expect(await ours('JOIN user_credentials c ON c.user_id = u.id')).toBe(0);
    const statuses = (await h.pg.query(`SELECT DISTINCT status::text AS s FROM users WHERE email LIKE '%@wah.com' ORDER BY 1`)).rows.map((r) => r.s);
    expect(statuses).toEqual(['Active', 'Deactivated', 'Inactive', 'PendingActivation']);
    expect(await count(`SELECT count(*)::int AS n FROM facility_grantable_roles`)).toBe(4 * 7);
    expect(await count(`SELECT count(*)::int AS n FROM roles WHERE code IN ('DENTIST','MEDTECH','PHARMACIST','MHO','NURSE','ENCODER')`)).toBe(6);
  });

  it('step 2: Super Admin, one Facility Admin per facility, the shared password and sample requests; an employee signs in through an app only', async () => {
    await expect(seedPresentationAdmins(h.pg, 'short', () => undefined)).rejects.toThrow(/at least/);
    const lines: string[] = [];
    await seedPresentationAdmins(h.pg, PASSWORD, (l) => lines.push(l));
    await seedPresentationAdmins(h.pg, PASSWORD, (l) => lines.push(l));
    expect(lines.join('\n')).not.toContain(PASSWORD);
    expect(await count(`SELECT count(*)::int AS n FROM administrative_assignments a JOIN users u ON u.id = a.user_id WHERE u.email LIKE '%@wah.admin.com'`)).toBe(5);
    expect(await count(`SELECT count(*)::int AS n FROM users WHERE email LIKE '%@wah.admin.com'`)).toBe(5); // only the administrators
    expect(await ours('JOIN user_credentials c ON c.user_id = u.id')).toBe(22 - 2); // all but the two Pending Activation
    const states = (await h.pg.query(`SELECT status::text AS s FROM module_change_requests ORDER BY 1`)).rows.map((r) => r.s);
    expect(states).toEqual(['Approved', 'Pending', 'Rejected']);
    expect(await count(`SELECT count(*)::int AS n FROM access_requests WHERE status = 'Pending'`)).toBe(2);

    const signIn = (email: string, app?: { clientId: string; clientSecret: string }) =>
      h.get(AuthenticationService).authenticateUser({ email, password: PASSWORD, serviceCredentials: app ?? null, client: { ip: null, userAgent: null } });
    // The portal is for administrators only; the nurse signs in through her WAH app.
    expect((await signIn('ana.mae.bautista@wah.com')).outcome).toBe('NoPortalAccess');
    const cred = await issueServiceCredential(h.get(DATABASE), 'WAH4C');
    expect((await signIn('ana.mae.bautista@wah.com', { clientId: cred.clientId, clientSecret: cred.secret })).outcome).toBe('Authenticated');

    const fa = await signIn('admin.manila@wah.admin.com');
    if (fa.outcome !== 'Authenticated') throw new Error(fa.outcome);
    const userId = (await h.pg.query(`SELECT id FROM users WHERE email = 'admin.manila@wah.admin.com'`)).rows[0].id;
    const me = await h.get(OwnSessionService).whoAmI({ userId, sessionId: fa.sessionId });
    expect(me).toMatchObject({ role: 'Facility Admin' });
    expect(me.facilities[0]!.roles.map((r) => r.code)).toEqual(['ADMINISTRATOR']);
    expect(me.facilities[0]!.permissions).toEqual(expect.arrayContaining(['facility-settings:manage']));
    expect((await signIn('superadmin@wah.admin.com')).outcome).toBe('Authenticated');
    expect((await signIn('mark.gonzales@wah.com')).outcome).toBe('InvalidCredentials'); // Deactivated
  });
});
