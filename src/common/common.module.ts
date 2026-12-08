import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessGuard } from './auth/access.guard';
import { AUDIT_SINK, AuditService, LoggingAuditSink } from './audit/audit.service';
import { MongoAuditSink } from './audit/mongo-audit.sink';
import { MongoAuditStore } from './audit/mongo-audit-store';
import { OutboxRelay } from './audit/outbox-relay';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './http/health.controller';
import { RateLimitGuard } from './http/rate-limit';

/**
 * Shared infrastructure (CLAUDE.md section 7): relational database access, the audit writer and
 * the global session/actor guard; the decision enum and errors to come.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  controllers: [HealthController],
  providers: [
    MongoAuditStore,
    // MongoDB when MONGO_URL is set; otherwise the interim log sink (local development without MongoDB).
    {
      provide: AUDIT_SINK,
      inject: [MongoAuditStore],
      useFactory: (store: MongoAuditStore) => (store.enabled ? new MongoAuditSink(store) : new LoggingAuditSink()),
    },
    OutboxRelay,
    AuditService,
    // Deny by default: every endpoint needs @Public or @UseCase (CLAUDE.md section 7).
    // Per-IP limits on sign-in, recovery and activation run first, before any database work.
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
  exports: [DatabaseModule, AuditService, MongoAuditStore, OutboxRelay],
})
export class CommonModule {}
