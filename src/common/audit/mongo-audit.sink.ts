import { Injectable } from '@nestjs/common';
import { uuidv7 } from '../use-case/uuid-v7';
import type { AuditRecord } from './audit-record';
import { toAuditDocument } from './audit-document';
import type { AuditSink } from './audit.service';
import { MongoAuditStore } from './mongo-audit-store';

/**
 * Writes Denied/Failure records (and every UC-AGA-07 decision) straight to MongoDB: insert only
 * (rule 5). Throws when MongoDB cannot take the record, so `recordDirectOrThrow` callers fail closed.
 */
@Injectable()
export class MongoAuditSink implements AuditSink {
  constructor(private readonly store: MongoAuditStore) {}

  async write(record: AuditRecord): Promise<void> {
    await (await this.store.collection()).insertOne(toAuditDocument(record, { id: uuidv7(), source: 'direct' }));
  }
}
