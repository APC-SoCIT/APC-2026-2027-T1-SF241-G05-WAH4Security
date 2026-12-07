import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DATABASE, type Database, type Tx } from '../database/database';
import type { AuditRecord } from './audit-record';
import { auditSeverity } from './audit-severity';

/** How long a facility's WAH group is remembered for audit records (UC-FMG-02 can change it). */
const GROUP_CACHE_MS = 60_000;

/** Where Denied/Failure records go directly, outside any (rolled-back) transaction. */
export interface AuditSink {
  write(record: AuditRecord): Promise<void>;
}
export const AUDIT_SINK = Symbol('AUDIT_SINK');

/**
 * INTERIM sink while MongoDB is not set up (the user deferred it on 2026-12-05).
 * TODO(audit-mongo): replace with the MongoDB insert-only writer (rule 5) once MONGO_URL exists.
 * Writes one structured log line per record. Records never carry secrets (see AuditRecord).
 */
@Injectable()
export class LoggingAuditSink implements AuditSink {
  private readonly logger = new Logger('Audit');

  async write(record: AuditRecord): Promise<void> {
    this.logger.log(JSON.stringify(record));
  }
}

/**
 * The single audit writer every module uses (CLAUDE.md section 7); no module writes audit
 * storage directly.
 *  - Success: `recordInTransaction` writes to the outbox in the same transaction as the change,
 *    so the change and its audit record commit or roll back together (decision Q8).
 *  - Denied/Failure: `recordDirect` writes straight to the audit sink, after any rollback (rule 4).
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('AuditService');

  private readonly groups = new Map<string, { group: string | null; at: number }>();

  constructor(
    @Inject(AUDIT_SINK) private readonly sink: AuditSink,
    @Optional() @Inject(DATABASE) private readonly db?: Database,
  ) {}

  /**
   * Adds the portal's fields to a record: its severity, and the WAH group of its facility.
   * The group lookup is best effort: if it fails the record keeps `wah_group: null`, so a database
   * problem never stops a record from being written.
   */
  private async enrich(record: AuditRecord, tx?: Tx): Promise<AuditRecord> {
    return { ...record, severity: record.severity ?? auditSeverity(record), wah_group: record.wah_group ?? (await this.groupOf(record.facility_id, tx)) };
  }

  private async groupOf(facilityId: string | null, tx?: Tx): Promise<string | null> {
    const db = tx ?? this.db;
    if (!facilityId || !db) return null;
    const hit = this.groups.get(facilityId);
    if (hit && Date.now() - hit.at < GROUP_CACHE_MS) return hit.group;
    try {
      const row = await db.selectFrom('facilities').select('wah_group').where('id', '=', facilityId).executeTakeFirst();
      const group = row?.wah_group ?? null;
      this.groups.set(facilityId, { group, at: Date.now() });
      return group;
    } catch {
      return null;
    }
  }

  async recordInTransaction(tx: Tx, original: AuditRecord): Promise<void> {
    const record = await this.enrich(original, tx);
    await tx
      .insertInto('outbox_events')
      .values({
        aggregate_type: record.target?.type ?? 'none',
        aggregate_id: record.target?.id ?? null,
        event_type: record.action,
        actor_user_id: record.actor.type === 'User' ? record.actor.id : null,
        payload: JSON.stringify(record),
      })
      .execute();
  }

  /**
   * Never throws: a failing audit store must not turn a denial into a different response.
   * Callers that must fail closed on audit errors (UC-AGA-07) use `recordDirectOrThrow`.
   */
  async recordDirect(record: AuditRecord): Promise<void> {
    try {
      await this.sink.write(await this.enrich(record));
    } catch (e) {
      this.logger.error(`Audit write failed for ${record.use_case_code ?? 'ops'} ${record.action}: ${(e as Error).message}`);
    }
  }

  async recordDirectOrThrow(record: AuditRecord): Promise<void> {
    await this.sink.write(await this.enrich(record));
  }
}
