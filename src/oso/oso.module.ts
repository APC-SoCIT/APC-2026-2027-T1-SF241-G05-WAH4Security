import { OversightController } from './oversight.controller';
import { Module } from '@nestjs/common';
import { DATABASE, type Database } from '../common/database/database';
import { MongoAuditStore } from '../common/audit/mongo-audit-store';
import { AUDIT_QUERY } from './audit-query';
import { MongoAuditQuery } from './mongo-audit-query';
import { OperationalReportService } from './operational-report.service';
import { OutboxAuditQuery } from './outbox-audit-query';
import { OversightReviewService } from './oversight-review.service';

/**
 * Module 5 (OSO): Monitoring Operations & Security. No submodules.
 * Use cases: UC-OSO-01, UC-OSO-02 (Figure VIIIl). Central Administrators only (C8).
 * AUDIT_QUERY reads MongoDB when it is configured; otherwise the interim outbox reader (Success only).
 */
@Module({
  controllers: [OversightController],
  providers: [
    {
      provide: AUDIT_QUERY,
      inject: [MongoAuditStore, DATABASE],
      useFactory: (store: MongoAuditStore, db: Database) => (store.enabled ? new MongoAuditQuery(store) : new OutboxAuditQuery(db)),
    },
    OversightReviewService,
    OperationalReportService,
  ],
  exports: [OversightReviewService, OperationalReportService],
})
export class OsoModule {}
