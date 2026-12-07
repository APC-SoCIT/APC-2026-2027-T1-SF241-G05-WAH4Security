import { Inject, Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import type { Collection, MongoClient } from 'mongodb';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env.schema';
import { AUDIT_COLLECTION, type AuditDocument } from './audit-document';
import { createMongoClient } from './mongo-client.factory';

/**
 * The MongoDB audit store connection, or nothing when MONGO_URL is not set (local development and
 * tests without MongoDB; Denied/Failure records then go to the interim log sink).
 * The app's MongoDB user should hold only insert + find on audit_logs (rule 5).
 */
@Injectable()
export class MongoAuditStore implements OnApplicationShutdown {
  private readonly logger = new Logger('MongoAuditStore');
  readonly client: MongoClient | null;
  readonly dbName: string;

  constructor(@Inject(ENV) env: Env) {
    this.dbName = env.MONGO_DB;
    this.client = env.MONGO_URL
      ? createMongoClient(env.MONGO_URL, {
          appName: 'wahrden-backend',
          serverSelectionTimeoutMS: env.MONGO_TIMEOUT_MS,
          connectTimeoutMS: env.MONGO_TIMEOUT_MS,
          socketTimeoutMS: env.MONGO_TIMEOUT_MS * 2,
          retryWrites: true,
        })
      : null;
    if (!this.client) this.logger.warn('MONGO_URL is not set: audit records for Denied/Failure go to the log only (TODO(audit-mongo)).');
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  /**
   * The audit collection. Only call when `enabled`.
   * Connects first: `connect()` is a no-op on a live client, and reopens one the driver closed
   * after a server-selection failure, so writes resume once MongoDB is reachable again.
   */
  async collection(): Promise<Collection<AuditDocument>> {
    if (!this.client) throw new Error('MongoDB audit store is not configured');
    await this.client.connect();
    return this.client.db(this.dbName).collection<AuditDocument>(AUDIT_COLLECTION);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client?.close();
  }
}
