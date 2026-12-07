import type { AuditSeverity } from '../common/audit/audit-severity';
import type { AuditOutcome, AuditRecord } from '../common/audit/audit-record';

/** Filters for reading the audit trail (UC-OSO-01, UC-OSO-02). All times are UTC. */
export interface AuditFilter {
  from: Date;
  to: Date;
  useCaseCode?: string;
  outcome?: AuditOutcome;
  actorUserId?: string;
  facilityId?: string;
  /** Portal filters. */
  severity?: AuditSeverity;
  wahGroup?: 'WAH4C' | 'WAH4H';
}

export interface AuditPage {
  records: (AuditRecord & { record_id: string })[];
  /** Opaque; pass back as `cursor` for the next (older) page; null when there is none. */
  nextCursor: string | null;
}

export interface AuditActivityRow {
  useCase: string;
  outcome: AuditOutcome;
  count: number;
}

/** What the current audit source can and cannot show; returned with every OSO result. */
export interface AuditCoverage {
  source: 'PostgresOutbox' | 'MongoDB';
  /** Outcomes this source holds. */
  outcomes: AuditOutcome[];
  /** Plain-language list of what is missing from this source. */
  missing: string[];
}

/**
 * Read side of the audit trail, used only by OSO: MongoAuditQuery when MongoDB is configured,
 * otherwise OutboxAuditQuery (the Postgres outbox; Success records only).
 */
export interface AuditQuery {
  readonly coverage: AuditCoverage;
  search(filter: AuditFilter, page: { limit: number; cursor?: string }): Promise<AuditPage>;
  countByUseCaseAndOutcome(filter: Pick<AuditFilter, 'from' | 'to'>): Promise<AuditActivityRow[]>;
}
export const AUDIT_QUERY = Symbol('AUDIT_QUERY');
