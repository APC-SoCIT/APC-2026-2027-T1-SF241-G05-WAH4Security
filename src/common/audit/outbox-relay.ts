import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { sql } from 'kysely';
import { MongoBulkWriteError, MongoServerError } from 'mongodb';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env.schema';
import { DATABASE, type Database } from '../database/database';
import { toAuditDocument } from './audit-document';
import type { AuditRecord } from './audit-record';
import { MongoAuditStore } from './mongo-audit-store';

const DUPLICATE_KEY = 11000;
const BATCH = 100;

export interface RelayResult {
  published: number;
  failed: number;
}

/**
 * Relays Success audit records from the PostgreSQL outbox (written in the same transaction as the
 * change) to MongoDB, then marks them published. Idempotent: each document's `_id` is derived from
 * the outbox id, so a record relayed twice (a crash between insert and mark) is a duplicate-key
 * error that counts as already published. Rows are claimed with FOR UPDATE SKIP LOCKED, so several
 * app instances can run the relay at once.
 * Runs every AUDIT_RELAY_INTERVAL_MS when MongoDB is configured; `relayOnce()` runs one batch.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('OutboxRelay');
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<RelayResult> | null = null;

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly store: MongoAuditStore,
    @Inject(ENV) private readonly env: Env,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.store.enabled || this.env.AUDIT_RELAY_INTERVAL_MS === 0) return;
    this.timer = setInterval(() => void this.tick(), this.env.AUDIT_RELAY_INTERVAL_MS);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    try {
      const r = await this.relayOnce();
      if (r.failed) this.logger.warn(`Outbox relay: ${r.failed} record(s) not published; will retry.`);
    } catch (e) {
      this.logger.error(`Outbox relay failed: ${(e as Error).message}`);
    }
  }

  /** Publishes one batch of unpublished outbox records. */
  relayOnce(): Promise<RelayResult> {
    if (!this.store.enabled) return Promise.resolve({ published: 0, failed: 0 });
    this.running ??= this.relayBatch().finally(() => (this.running = null));
    return this.running;
  }

  private relayBatch(): Promise<RelayResult> {
    return this.db.transaction().execute(async (tx) => {
      const rows = await tx
        .selectFrom('outbox_events')
        .select(['id', 'event_type', 'aggregate_type', 'aggregate_id', 'payload', 'occurred_at'])
        .where('published_at', 'is', null)
        .orderBy('id')
        .limit(BATCH)
        .forUpdate()
        .skipLocked()
        .execute();
      if (!rows.length) return { published: 0, failed: 0 };

      const docs = rows.map((r) => toAuditDocument(outboxRecord(r), { id: outboxDocumentId(r.id), source: 'outbox', createdAt: r.occurred_at }));
      const failedIds = new Set<string>();
      let error: string | null = null;
      try {
        await (await this.store.collection()).insertMany(docs, { ordered: false });
      } catch (e) {
        // A document counts as published only when MongoDB holds it: inserted now, or a duplicate
        // key (relayed before). A bulk error whose counts do not add up (for example a lost
        // connection mid-batch) marks the whole batch failed; the retry is idempotent.
        const all = () => docs.forEach((d) => failedIds.add(d._id));
        if (e instanceof MongoBulkWriteError) {
          const writeErrors = [e.writeErrors].flat();
          const dup = writeErrors.filter((we) => we.code === DUPLICATE_KEY).length;
          const other = writeErrors.filter((we) => we.code !== DUPLICATE_KEY);
          if (writeErrors.length && e.result.insertedCount + dup + other.length === docs.length) {
            for (const we of other) failedIds.add(docs[we.index]!._id);
            error = other.length ? `bulk write: ${other.length} failed (${other[0]!.code})` : null;
          } else {
            all();
            error = 'bulk write interrupted';
          }
        } else {
          all();
          error = e instanceof MongoServerError ? `${e.codeName ?? 'MongoServerError'} ${e.code ?? ''}`.trim() : (e as Error).name;
        }
      }

      const ok = rows.filter((r) => !failedIds.has(outboxDocumentId(r.id))).map((r) => r.id);
      const bad = rows.filter((r) => failedIds.has(outboxDocumentId(r.id))).map((r) => r.id);
      if (ok.length) await tx.updateTable('outbox_events').set({ published_at: sql`now()`, last_publish_error: null }).where('id', 'in', ok).execute();
      if (bad.length) {
        await tx
          .updateTable('outbox_events')
          .set({ publish_attempts: sql`publish_attempts + 1`, last_publish_error: (error ?? 'unknown').slice(0, 200) })
          .where('id', 'in', bad)
          .execute();
      }
      return { published: ok.length, failed: bad.length };
    });
  }
}

/** `_id` of the MongoDB document relayed from an outbox row. */
export const outboxDocumentId = (outboxId: string | number | bigint): string => `outbox-${outboxId}`;

/**
 * Outbox payloads are AuditRecords, except those written by ops scripts (scripts/db/outbox.ts),
 * which use their own shape and have no use case (C5, C7).
 */
function outboxRecord(r: { event_type: string; aggregate_type: string; aggregate_id: string | null; payload: unknown; occurred_at: Date }): AuditRecord {
  const p = (r.payload ?? {}) as Record<string, unknown>;
  if ('use_case_code' in p && 'actor' in p) return p as unknown as AuditRecord;
  const target = (p.target as AuditRecord['target']) ?? { type: r.aggregate_type, id: r.aggregate_id };
  return {
    occurred_at: r.occurred_at,
    use_case_code: null,
    action: typeof p.action === 'string' ? p.action : r.event_type,
    outcome: 'Success',
    actor: { type: 'System', id: null },
    target: { ...target, ...(typeof p.source === 'string' ? { ops_script: p.source } : {}) },
    facility_id: null,
    session_id: null,
    request_id: null,
    before: p.before ?? null,
    after: p.after ?? null,
  };
}
