import { Module } from '@nestjs/common';
import { AUDIT_QUERY } from './audit-query';
import { OperationalReportService } from './operational-report.service';
import { OutboxAuditQuery } from './outbox-audit-query';
import { OversightReviewService } from './oversight-review.service';

/**
 * Module 5 (OSO): Monitoring Operations & Security. No submodules.
 * Use cases: UC-OSO-01, UC-OSO-02 (Figure VIIIl). Central Administrators only (C8).
 * AUDIT_QUERY is the interim outbox reader; TODO(audit-mongo): bind the MongoDB reader instead.
 */
@Module({
  providers: [{ provide: AUDIT_QUERY, useClass: OutboxAuditQuery }, OversightReviewService, OperationalReportService],
  exports: [OversightReviewService, OperationalReportService],
})
export class OsoModule {}
