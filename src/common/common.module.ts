import { Global, Module } from '@nestjs/common';
import { AUDIT_SINK, AuditService, LoggingAuditSink } from './audit/audit.service';
import { DatabaseModule } from './database/database.module';

/**
 * Shared infrastructure (CLAUDE.md section 7): relational database access and the audit writer;
 * actor guards, the decision enum and errors to come.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  // TODO(audit-mongo): bind AUDIT_SINK to the MongoDB writer once MongoDB is set up.
  providers: [{ provide: AUDIT_SINK, useClass: LoggingAuditSink }, AuditService],
  exports: [DatabaseModule, AuditService],
})
export class CommonModule {}
