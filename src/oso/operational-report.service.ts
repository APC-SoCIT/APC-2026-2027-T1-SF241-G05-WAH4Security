import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database } from '../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { invalid } from '../common/use-case/errors';
import { parseInput, runUseCase } from '../common/use-case/run-use-case';
import { uuidv7 } from '../common/use-case/uuid-v7';
import { AUDIT_QUERY, type AuditActivityRow, type AuditCoverage, type AuditQuery } from './audit-query';
import { type OperationalSnapshot, readOperationalSnapshot } from './operational-snapshot';

const MAX_PERIOD_DAYS = 366;

export const reportSchema = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    /** `csv` adds the activity table as CSV text (export is lower priority; no file storage). */
    format: z.enum(['json', 'csv']).default('json'),
  })
  .strict();

export interface OperationalReport {
  reportId: string;
  generatedAt: Date;
  generatedBy: string;
  period: { from: Date; to: Date };
  /** State at generation time (not at the end of the period). */
  snapshot: OperationalSnapshot;
  /** Audited actions in the period, by use case and outcome. */
  activity: AuditActivityRow[];
  totals: { Success: number; Denied: number; Failure: number };
  coverage: AuditCoverage;
  csv?: string;
}

@Injectable()
export class OperationalReportService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(AUDIT_QUERY) private readonly auditQuery: AuditQuery,
  ) {}

  /**
   * UC-OSO-02 Generate Operational Report. Actor: WAH Central Administrator only (C8).
   * Separate from UC-OSO-01 (no include/extend between them).
   *
   * TODO(report-content): the report's content is not specified anywhere yet. This is a minimal,
   * conservative version: the current operational snapshot plus counts of audited actions in the
   * period by use case and outcome; counts only, no personal data. Confirm with the lead developers.
   * INTERIM (TODO(audit-mongo)): counts come from the Postgres outbox, so they cover Success only;
   * Denied/Failure and UC-AGA-07 decisions read 0 until MongoDB exists (see `coverage`).
   * The report is returned, not stored. Generating it is audited (period and row count).
   */
  generateOperationalReport(caller: UserCaller, input: unknown): Promise<OperationalReport> {
    return runUseCase<OperationalReport>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-OSO-02',
        action: 'GenerateOperationalReport',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'operational_report', id: null },
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(reportSchema, input);
        if (cmd.from >= cmd.to) throw invalid('InvalidPeriod', ['from', 'to']);
        if (cmd.to.getTime() - cmd.from.getTime() > MAX_PERIOD_DAYS * 24 * 60 * 60 * 1000) throw invalid('PeriodTooLong', ['from', 'to']);

        const snapshot = await readOperationalSnapshot(tx);
        const activity = await this.auditQuery.countByUseCaseAndOutcome({ from: cmd.from, to: cmd.to });
        const totals = { Success: 0, Denied: 0, Failure: 0 };
        for (const r of activity) totals[r.outcome] += r.count;
        const reportId = uuidv7();
        const report: OperationalReport = {
          reportId,
          generatedAt: snapshot.asOf,
          generatedBy: actor.userId,
          period: { from: cmd.from, to: cmd.to },
          snapshot,
          activity,
          totals,
          coverage: this.auditQuery.coverage,
          ...(cmd.format === 'csv' ? { csv: toCsv(activity) } : {}),
        };
        return {
          result: report,
          audit: {
            target: { type: 'operational_report', id: reportId },
            session_id: actor.sessionId,
            after: { period: report.period, format: cmd.format, activity_rows: activity.length, source: this.auditQuery.coverage.source },
          },
        };
      },
    );
  }
}

/** Values are fixed codes and integers, so no quoting is needed; kept strict anyway. */
function toCsv(rows: AuditActivityRow[]): string {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return ['use_case,outcome,count', ...rows.map((r) => [r.useCase, r.outcome, r.count].map(cell).join(','))].join('\n') + '\n';
}
