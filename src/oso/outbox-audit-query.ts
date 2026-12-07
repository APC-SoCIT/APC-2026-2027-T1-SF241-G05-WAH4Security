import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuditOutcome, AuditRecord } from '../common/audit/audit-record';
import { DATABASE, type Database } from '../common/database/database';
import type { AuditActivityRow, AuditCoverage, AuditFilter, AuditPage, AuditQuery } from './audit-query';

/**
 * INTERIM audit reader over `outbox_events` (MongoDB is not set up yet).
 *
 * The outbox only ever receives Success records (written in the same transaction as the change).
 * Denied and Failure records, and every UC-AGA-07 authorization decision, go straight to the audit
 * sink, which today is only a log. So until MongoDB exists this reader CANNOT show: refused or
 * failed attempts (wrong actor, invalid input, lockouts, ...), sign-in failures, or authorization
 * decisions. Every OSO result carries `coverage` saying so.
 * TODO(audit-mongo): replace with the MongoDB reader.
 */
@Injectable()
export class OutboxAuditQuery implements AuditQuery {
  readonly coverage: AuditCoverage = {
    source: 'PostgresOutbox',
    outcomes: ['Success'],
    missing: [
      'Denied and Failure records (refused or failed attempts, including failed sign-ins)',
      'UC-AGA-07 authorization decisions (Authorized and Denied)',
    ],
  };

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async search(f: AuditFilter, page: { limit: number; cursor?: string }): Promise<AuditPage> {
    // The outbox holds Success records only: a filter on another outcome matches nothing here.
    if (f.outcome && f.outcome !== 'Success') return { records: [], nextCursor: null };
    let q = this.db
      .selectFrom('outbox_events')
      .select(['id', 'payload'])
      .where('occurred_at', '>=', f.from)
      .where('occurred_at', '<', f.to)
      .orderBy('id', 'desc')
      .limit(page.limit + 1);
    if (f.useCaseCode) q = q.where(sql<string>`payload->>'use_case_code'`, '=', f.useCaseCode);
    if (f.actorUserId) q = q.where('actor_user_id', '=', f.actorUserId);
    if (f.facilityId) q = q.where(sql<string>`payload->>'facility_id'`, '=', f.facilityId);
    if (f.severity) q = q.where(sql<string>`payload->>'severity'`, '=', f.severity);
    if (f.wahGroup) q = q.where(sql<string>`payload->>'wah_group'`, '=', f.wahGroup);
    if (page.cursor) {
      if (!/^\d{1,19}$/.test(page.cursor)) return { records: [], nextCursor: null };
      q = q.where('id', '<', page.cursor);
    }
    const rows = await q.execute();
    const more = rows.length > page.limit;
    const kept = more ? rows.slice(0, page.limit) : rows;
    return {
      records: kept.map((r) => ({ ...(r.payload as unknown as AuditRecord), record_id: String(r.id) })),
      nextCursor: more ? String(kept[kept.length - 1]!.id) : null,
    };
  }

  async countByUseCaseAndOutcome(f: Pick<AuditFilter, 'from' | 'to'>): Promise<AuditActivityRow[]> {
    const rows = await this.db
      .selectFrom('outbox_events')
      .select([sql<string>`coalesce(payload->>'use_case_code', 'ops')`.as('useCase'), sql<string>`payload->>'outcome'`.as('outcome'), (eb) => eb.fn.countAll<string>().as('count')])
      .where('occurred_at', '>=', f.from)
      .where('occurred_at', '<', f.to)
      .groupBy([sql`1`, sql`2`])
      .orderBy(sql`1`)
      .orderBy(sql`2`)
      .execute();
    return rows.map((r) => ({ useCase: r.useCase, outcome: r.outcome as AuditOutcome, count: Number(r.count) }));
  }
}
