import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AccessGuard } from './auth/access.guard';
import { AUDIT_SINK, AuditService, LoggingAuditSink } from './audit/audit.service';
import { DatabaseModule } from './database/database.module';

/**
 * Shared infrastructure (CLAUDE.md section 7): relational database access, the audit writer and
 * the global session/actor guard; the decision enum and errors to come.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  // TODO(audit-mongo): bind AUDIT_SINK to the MongoDB writer once MongoDB is set up.
  providers: [
    { provide: AUDIT_SINK, useClass: LoggingAuditSink },
    AuditService,
    // Deny by default: every endpoint needs @Public or @UseCase (CLAUDE.md section 7).
    { provide: APP_GUARD, useClass: AccessGuard },
  ],
  exports: [DatabaseModule, AuditService],
})
export class CommonModule {}
