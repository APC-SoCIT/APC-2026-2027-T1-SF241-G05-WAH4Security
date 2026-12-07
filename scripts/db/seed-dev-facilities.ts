/**
 * DEV ONLY: loads the fictional Metro Manila demo facilities in seeds/dev-facilities.json.
 *
 *   pnpm db:seed:dev-facilities
 *
 * Refuses to run unless .env points at the Neon dev branch. Each facility is created through the
 * real UC-FMG-01 service method, so it is validated and audited like any onboarding. The acting
 * WAH Central Administrator is a dedicated, password-less ops account (`dev-seeder@example.test`)
 * created here the way the bootstrap script creates the first admin (C5: admin scopes are
 * ops-script only). A 10-minute session is opened for the run and ended afterwards. No real
 * person's account or password is used.
 * Idempotent: facilities whose code already exists are skipped.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'kysely';
import { AuditService, LoggingAuditSink } from '../../src/common/audit/audit.service';
import { newSessionToken } from '../../src/common/auth/session-token';
import { createDatabase } from '../../src/common/database/database';
import { FacilityInformationService } from '../../src/fmg/fa/facility-information.service';
import { FacilityOnboardingService } from '../../src/fmg/fa/facility-onboarding.service';

const SEEDER_EMAIL = 'dev-seeder@example.test';

interface DemoFacility {
  code: string;
  name: string;
  facilityType: string;
  dohCode: string;
  wahGroup: 'WAH4C' | 'WAH4H';
  philhealthAccreditation?: string;
  address: Record<string, unknown>;
}

async function main(): Promise<void> {
  if (process.env.NEON_BRANCH !== 'dev' || !process.env.DATABASE_URL?.includes('ep-frosty-tree')) {
    throw new Error('Refusing to run: .env is not the Neon dev branch.');
  }
  const db = createDatabase(process.env.DATABASE_URL, { max: 2 });
  let sessionId: string | null = null;
  try {
    const { facilities } = JSON.parse(readFileSync(join(__dirname, '../../seeds/dev-facilities.json'), 'utf8')) as { facilities: DemoFacility[] };
    const rows = await db.selectFrom('facilities').select(['id', 'code', 'doh_code']).where('code', 'in', facilities.map((f) => f.code)).execute();
    const existing = new Set(rows.map((r) => r.code));
    const todo = facilities.filter((f) => !existing.has(f.code));
    // Facilities created before migration 11 lack the onboarding-form fields: fill them in (UC-FMG-02).
    const stale = rows.filter((r) => r.doh_code === null).map((r) => ({ id: r.id, f: facilities.find((f) => f.code === r.code)! }));
    if (!todo.length && !stale.length) {
      console.log(`All ${facilities.length} demo facilities already exist and are complete; nothing to do.`);
      return;
    }

    const seeder = await db.transaction().execute(async (tx) => {
      let u = await tx.selectFrom('users').select('id').where('email', '=', SEEDER_EMAIL).executeTakeFirst();
      if (!u) {
        u = await tx.insertInto('users').values({ email: SEEDER_EMAIL, display_name: 'Dev Seeder (ops, no password)' }).returning('id').executeTakeFirstOrThrow();
      }
      const scope = await tx.selectFrom('administrative_assignments').select('scope').where('user_id', '=', u.id).where('revoked_at', 'is', null).executeTakeFirst();
      if (!scope) await tx.insertInto('administrative_assignments').values({ user_id: u.id, scope: 'Central' }).execute();
      else if (scope.scope !== 'Central') throw new Error('dev seeder has a non-Central scope');
      return u.id;
    });
    const { tokenHash } = newSessionToken();
    sessionId = (
      await db
        .insertInto('user_sessions')
        .values({
          user_id: seeder,
          token_hash: tokenHash,
          idle_expires_at: sql`now() + interval '10 minutes'`,
          absolute_expires_at: sql`now() + interval '10 minutes'`,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
    ).id;

    const audit = new AuditService(new LoggingAuditSink());
    const svc = new FacilityOnboardingService(db, audit);
    const info = new FacilityInformationService(db, audit);
    const form = (f: DemoFacility) => ({ facilityType: f.facilityType, dohCode: f.dohCode, wahGroup: f.wahGroup, ...(f.philhealthAccreditation ? { philhealthAccreditation: f.philhealthAccreditation } : {}) });
    for (const f of todo) {
      const r = await svc.onboardHealthcareFacility({ userId: seeder, sessionId }, { code: f.code, name: f.name, address: f.address, ...form(f) });
      console.log(`created ${r.code}`);
    }
    for (const { id, f } of stale) {
      await info.updateFacilityInformation({ userId: seeder, sessionId }, { facilityId: id, ...form(f) });
      console.log(`completed ${f.code}`);
    }
    console.log(`${todo.length} demo facilities created, ${stale.length} completed, ${existing.size - stale.length} already complete.`);
  } finally {
    if (sessionId) {
      await db.updateTable('user_sessions').set({ revoked_at: sql`now()`, revoke_reason: 'DevSeedFinished' }).where('id', '=', sessionId).execute();
    }
    await db.destroy();
  }
}

main().catch((e: Error) => {
  console.error(`seed-dev-facilities failed: ${e.message}`);
  process.exit(1);
});
