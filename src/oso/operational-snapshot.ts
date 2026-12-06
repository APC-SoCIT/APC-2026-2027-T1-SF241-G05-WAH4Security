import { sql } from 'kysely';
import type { Tx } from '../common/database/database';

type Counts = Record<string, number>;
interface RequestCounts {
  onboarding: number;
  accessChange: number;
  moduleChange: number;
}

/** Current operational and security state, from Postgres. Counts only: no personal data. */
export interface OperationalSnapshot {
  asOf: Date;
  accounts: { byStatus: Counts; lockedNow: number; withoutPassword: number };
  sessions: { live: number; byApp: Counts };
  facilities: { byStatus: Counts };
  modules: { facilityModulesByStatus: Counts };
  requests: { pending: RequestCounts; approvedNotFulfilled: RequestCounts };
  serviceCredentials: { active: number; expiringWithin30Days: number };
  auditOutbox: { unpublished: number; oldestUnpublishedAt: Date | null };
}

const n = sql<string>`count(*)`.as('n');
const tally = (rows: { k: string; n: string }[]): Counts => Object.fromEntries(rows.map((r) => [r.k, Number(r.n)]));
const open = sql<boolean>`status = 'Pending' OR (status IN ('Approved', 'ModifiedApproved') AND fulfilled_at IS NULL)`;

/** Read inside the caller's transaction, so all counts come from one consistent view. */
export async function readOperationalSnapshot(tx: Tx): Promise<OperationalSnapshot> {
  const now = sql<Date>`now()`;
  const asOf = (await sql<{ now: Date }>`SELECT now() AS now`.execute(tx)).rows[0]!.now;
  const users = await tx.selectFrom('users').select([sql<string>`status::text`.as('k'), n]).groupBy('status').execute();
  const locked = await tx.selectFrom('user_credentials').select(n).where('locked_until', '>', now).executeTakeFirstOrThrow();
  const noPassword = await tx
    .selectFrom('users as u')
    .leftJoin('user_credentials as c', 'c.user_id', 'u.id')
    .select(n)
    .where('c.user_id', 'is', null)
    .where('u.status', '!=', 'Deactivated')
    .executeTakeFirstOrThrow();
  const sessions = await tx
    .selectFrom('user_sessions as s')
    .leftJoin('participating_services as p', 'p.id', 's.service_id')
    .select([sql<string>`coalesce(p.code, 'Portal')`.as('k'), n])
    .where('s.revoked_at', 'is', null)
    .where('s.idle_expires_at', '>', now)
    .where('s.absolute_expires_at', '>', now)
    .groupBy(sql`1`)
    .execute();
  const facilities = await tx.selectFrom('facilities').select([sql<string>`status::text`.as('k'), n]).groupBy('status').execute();
  const modules = await tx.selectFrom('facility_modules').select([sql<string>`status::text`.as('k'), n]).groupBy('status').execute();
  const access = await tx
    .selectFrom('access_requests')
    .select([sql<string>`request_type::text || ':' || CASE WHEN status = 'Pending' THEN 'pending' ELSE 'approved' END`.as('k'), n])
    .where(open)
    .groupBy(sql`1`)
    .execute();
  const moduleReq = await tx
    .selectFrom('module_change_requests')
    .select([sql<string>`CASE WHEN status = 'Pending' THEN 'pending' ELSE 'approved' END`.as('k'), n])
    .where(open)
    .groupBy(sql`1`)
    .execute();
  const creds = await tx
    .selectFrom('service_api_credentials')
    .select([n, sql<string>`count(*) FILTER (WHERE expires_at < now() + interval '30 days')`.as('soon')])
    .where('revoked_at', 'is', null)
    .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', now)]))
    .executeTakeFirstOrThrow();
  const outbox = await tx
    .selectFrom('outbox_events')
    .select([n, sql<Date | null>`min(occurred_at)`.as('oldest')])
    .where('published_at', 'is', null)
    .executeTakeFirstOrThrow();

  const a = tally(access);
  const m = tally(moduleReq);
  const byApp = tally(sessions);
  return {
    asOf,
    accounts: { byStatus: tally(users), lockedNow: Number(locked.n), withoutPassword: Number(noPassword.n) },
    sessions: { live: Object.values(byApp).reduce((x, y) => x + y, 0), byApp },
    facilities: { byStatus: tally(facilities) },
    modules: { facilityModulesByStatus: tally(modules) },
    requests: {
      pending: { onboarding: a['Onboarding:pending'] ?? 0, accessChange: a['AccessChange:pending'] ?? 0, moduleChange: m.pending ?? 0 },
      approvedNotFulfilled: { onboarding: a['Onboarding:approved'] ?? 0, accessChange: a['AccessChange:approved'] ?? 0, moduleChange: m.approved ?? 0 },
    },
    serviceCredentials: { active: Number(creds.n), expiringWithin30Days: Number(creds.soon) },
    auditOutbox: { unpublished: Number(outbox.n), oldestUnpublishedAt: outbox.oldest },
  };
}
