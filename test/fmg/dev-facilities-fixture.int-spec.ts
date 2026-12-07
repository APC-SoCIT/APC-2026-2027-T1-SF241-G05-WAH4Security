/** The dev-only Metro Manila demo facilities fixture is valid input for UC-FMG-01. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { seedDevDemo } from '../../scripts/db/seed-dev-demo';
import { type Harness, startHarness } from '../support/use-case-harness';

describe('seeds/dev-facilities.json (integration)', () => {
  let h: Harness;
  beforeAll(async () => (h = await startHarness()));
  afterAll(() => h.close());

  it('onboards all 10 demo facilities through UC-FMG-01, spread across Metro Manila cities', async () => {
    const { facilities } = JSON.parse(readFileSync(join(__dirname, '../../seeds/dev-facilities.json'), 'utf8')) as {
      facilities: ({ code: string; name: string; address: Record<string, unknown> } & Record<string, unknown>)[];
    };
    expect(facilities).toHaveLength(10);
    expect(facilities.every((f) => f.code.startsWith('DEMO-') && f.name.startsWith('Sample '))).toBe(true);
    const admin = await h.fx.central();
    const svc = h.get(FacilityOnboardingService);
    for (const f of facilities) await svc.onboardHealthcareFacility(admin, f);
    const rows = (await h.pg.query(`SELECT city_municipality, region, latitude::float8 AS lat FROM facilities WHERE code LIKE 'DEMO-%'`)).rows;
    expect(new Set(rows.map((r) => r.city_municipality)).size).toBe(10);
    expect(rows.every((r) => r.region === 'NCR' && r.lat > 14.3 && r.lat < 14.8)).toBe(true);
  });

  it('seed-dev-demo (after the facilities) adds people in every status and requests in every state, never an admin, idempotently', async () => {
    await h.pg.query(`INSERT INTO participating_services (code, name) VALUES ('WAH4C', 'WAH4Clinic') ON CONFLICT (code) DO NOTHING`);
    const seeder = await h.fx.user({ email: 'dev-seeder@example.test' });
    await h.fx.scope(seeder, 'Central');
    const psg = (await h.pg.query(`SELECT id FROM facilities WHERE code = 'DEMO-PSG-01'`)).rows[0].id;
    const faEmail = `demo-fa-${Date.now()}@example.test`;
    await h.fx.scope(await h.fx.user({ email: faEmail }), 'Facility', psg);
    const admins = async () => (await h.pg.query(`SELECT count(*)::int AS n FROM administrative_assignments`)).rows[0].n;
    const adminsBefore = await admins();

    const lines: string[] = [];
    await seedDevDemo(h.pg, { facilityAdminEmail: faEmail, log: (l) => lines.push(l) });
    const statuses = (await h.pg.query(`SELECT DISTINCT status::text FROM users WHERE email LIKE 'demo.%' ORDER BY 1`)).rows.map((r) => r.status);
    expect(statuses).toEqual(['Active', 'Deactivated', 'Inactive', 'PendingActivation']);
    const requests = (await h.pg.query(`SELECT DISTINCT status::text FROM access_requests WHERE facility_id = $1 UNION SELECT DISTINCT status::text FROM module_change_requests WHERE facility_id = $1`, [psg])).rows.map((r) => r.status);
    expect(requests).toEqual(expect.arrayContaining(['Pending', 'Approved', 'Rejected']));
    const modules = (await h.pg.query(`SELECT DISTINCT status::text FROM facility_modules fm JOIN modules m ON m.id = fm.module_id WHERE m.code LIKE 'DEMO-%'`)).rows.map((r) => r.status);
    expect(modules).toEqual(expect.arrayContaining(['Enabled', 'Disabled', 'ConfigFailed']));
    expect(await admins()).toBe(adminsBefore);
    expect(lines.join('\n')).not.toMatch(/token|password_hash/i);

    // Second run: nothing new, except passwords when DEV_SEED_USER_PASSWORD is now given.
    const count = async () => (await h.pg.query(`SELECT (SELECT count(*) FROM users)::int + (SELECT count(*) FROM access_requests)::int AS n`)).rows[0].n;
    const before = await count();
    const again: string[] = [];
    await seedDevDemo(h.pg, { facilityAdminEmail: faEmail, userPassword: 'a demo passphrase', log: (l) => again.push(l) });
    expect(await count()).toBe(before);
    const creds = (await h.pg.query(`SELECT count(*)::int AS n FROM users u JOIN user_credentials c ON c.user_id = u.id WHERE u.email LIKE 'demo.%'`)).rows[0].n;
    expect(creds).toBe(4);
  });
});
