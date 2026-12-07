import { Injectable } from '@nestjs/common';
import type { Filter } from 'mongodb';
import type { AuditOutcome } from '../common/audit/audit-record';
import { type AuditDocument, fromAuditDocument } from '../common/audit/audit-document';
import { MongoAuditStore } from '../common/audit/mongo-audit-store';
import type { AuditActivityRow, AuditCoverage, AuditFilter, AuditPage, AuditQuery } from './audit-query';

const encodeCursor = (d: Pick<AuditDocument, '_id' | 'created_at'>): string =>
  Buffer.from(JSON.stringify([d.created_at.toISOString(), d._id])).toString('base64url');

function decodeCursor(cursor: string): { at: Date; id: string } | null {
  try {
    const [at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [string, string];
    const d = new Date(at);
    return typeof id === 'string' && !Number.isNaN(d.getTime()) ? { at: d, id } : null;
  } catch {
    return null;
  }
}

/**
 * Audit-trail reader over MongoDB (find and aggregate only; rule 5). Holds every outcome. Success
 * records arrive through the outbox relay, normally within a few seconds of the change.
 */
@Injectable()
export class MongoAuditQuery implements AuditQuery {
  readonly coverage: AuditCoverage = {
    source: 'MongoDB',
    outcomes: ['Success', 'Denied', 'Failure'],
    missing: ['Success records not yet relayed from the PostgreSQL outbox (normally a few seconds old)'],
  };

  constructor(private readonly store: MongoAuditStore) {}

  async search(f: AuditFilter, page: { limit: number; cursor?: string }): Promise<AuditPage> {
    const q: Filter<AuditDocument> = { created_at: { $gte: f.from, $lt: f.to } };
    if (f.useCaseCode) q.use_case_code = f.useCaseCode;
    if (f.outcome) q.outcome = f.outcome;
    if (f.actorUserId) q.actor_user_id = f.actorUserId;
    if (f.facilityId) q.facility_id = f.facilityId;
    if (f.severity) q.severity = f.severity;
    if (f.wahGroup) q.wah_group = f.wahGroup;
    if (page.cursor) {
      const c = decodeCursor(page.cursor);
      if (!c) return { records: [], nextCursor: null };
      q.$or = [{ created_at: { $lt: c.at } }, { created_at: c.at, _id: { $lt: c.id } }];
    }
    const docs = await (await this.store.collection()).find(q).sort({ created_at: -1, _id: -1 }).limit(page.limit + 1).toArray();
    const more = docs.length > page.limit;
    const kept = more ? docs.slice(0, page.limit) : docs;
    return { records: kept.map(fromAuditDocument), nextCursor: more ? encodeCursor(kept[kept.length - 1]!) : null };
  }

  async countByUseCaseAndOutcome(f: Pick<AuditFilter, 'from' | 'to'>): Promise<AuditActivityRow[]> {
    const rows = await (await this.store.collection())
      .aggregate<{ _id: { u: string | null; o: AuditOutcome }; n: number }>([
        { $match: { created_at: { $gte: f.from, $lt: f.to } } },
        { $group: { _id: { u: '$use_case_code', o: '$outcome' }, n: { $sum: 1 } } },
        { $sort: { '_id.u': 1, '_id.o': 1 } },
      ])
      .toArray();
    return rows.map((r) => ({ useCase: r._id.u ?? 'ops', outcome: r._id.o, count: r.n }));
  }
}
