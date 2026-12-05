import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Tx } from '../database/database';
import type { AuditRecord } from './audit-record';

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

  constructor(@Inject(AUDIT_SINK) private readonly sink: AuditSink) {}

  async recordInTransaction(tx: Tx, record: AuditRecord): Promise<void> {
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
      await this.sink.write(record);
    } catch (e) {
      this.logger.error(`Audit write failed for ${record.use_case_code ?? 'ops'} ${record.action}: ${(e as Error).message}`);
    }
  }

  recordDirectOrThrow(record: AuditRecord): Promise<void> {
    return this.sink.write(record);
  }
}
