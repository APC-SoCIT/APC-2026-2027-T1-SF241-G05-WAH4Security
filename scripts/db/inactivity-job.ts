/**
 * Daily 51-day inactivity job (UC-IAL-02 automated path, decision 10, C9). Run once a day from cron:
 *
 *   pnpm ops:inactivity-job
 *
 * Builds only what the job needs (no MONGO_URL required while the audit sink is the interim logger).
 * TODO(scheduler): replace with an in-app scheduler once the deployment model is decided.
 */
import { AuditService, LoggingAuditSink } from '../../src/common/audit/audit.service';
import { createDatabase } from '../../src/common/database/database';
import { AccountStatusService } from '../../src/ial/account-status.service';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const db = createDatabase(url, { max: 2 });
  try {
    const svc = new AccountStatusService(db, new AuditService(new LoggingAuditSink()));
    const { markedInactive } = await svc.applyInactivityRule();
    console.log(`Inactivity job: ${markedInactive.length} account(s) marked Inactive.`);
  } finally {
    await db.destroy();
  }
}

main().catch((e: Error) => {
  console.error(`inactivity-job failed: ${e.message}`);
  process.exit(1);
});
