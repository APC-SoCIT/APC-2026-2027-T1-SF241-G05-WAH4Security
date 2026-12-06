/** The dev-only Metro Manila demo facilities fixture is valid input for UC-FMG-01. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';
import { type Harness, startHarness } from '../support/use-case-harness';

describe('seeds/dev-facilities.json (integration)', () => {
  let h: Harness;
  beforeAll(async () => (h = await startHarness()));
  afterAll(() => h.close());

  it('onboards all 10 demo facilities through UC-FMG-01, spread across Metro Manila cities', async () => {
    const { facilities } = JSON.parse(readFileSync(join(__dirname, '../../seeds/dev-facilities.json'), 'utf8')) as {
      facilities: { code: string; name: string; facilityType: string; address: Record<string, unknown> }[];
    };
    expect(facilities).toHaveLength(10);
    expect(facilities.every((f) => f.code.startsWith('DEMO-') && f.name.startsWith('Sample '))).toBe(true);
    const admin = await h.fx.central();
    const svc = h.get(FacilityOnboardingService);
    for (const f of facilities) await svc.onboardHealthcareFacility(admin, { code: f.code, name: f.name, facilityType: f.facilityType, address: f.address });
    const rows = (await h.pg.query(`SELECT city_municipality, region, latitude::float8 AS lat FROM facilities WHERE code LIKE 'DEMO-%'`)).rows;
    expect(new Set(rows.map((r) => r.city_municipality)).size).toBe(10);
    expect(rows.every((r) => r.region === 'NCR' && r.lat > 14.3 && r.lat < 14.8)).toBe(true);
  });
});
