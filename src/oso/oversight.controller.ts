import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { UseCase } from '../common/auth/use-case.decorator';
import { ApiZodQuery, Doc, openApiSchema, queryInput } from '../common/http/api-docs';
import { Caller } from '../common/http/caller';
import type { UserCaller } from '../common/use-case/caller';
import { OperationalReportService, reportSchema } from './operational-report.service';
import { OversightReviewService, reviewSchema } from './oversight-review.service';

const auditQuerySchema = reviewSchema.shape.audit.unwrap();

/** Module 5 (OSO): the audit log and dashboard (UC-OSO-01) and the operational report (UC-OSO-02). */
@ApiTags('Audit and reports')
@Controller()
export class OversightController {
  constructor(
    private readonly review: OversightReviewService,
    private readonly reports: OperationalReportService,
  ) {}

  @Get('audit')
  @UseCase('UC-OSO-01', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-OSO-01', 'Operational snapshot plus the audit log, filtered (date range, use case, outcome, actor, facility, severity, WAH group), newest first, with a cursor for the next page', 'Super Admin; Facility Admin (their WAH group)')
  @ApiZodQuery(auditQuerySchema)
  audit(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.review.reviewOperationalAndSecurityInformation(caller, { audit: queryInput(query, { numbers: ['limit'] }) });
  }

  @Get('reports/operational')
  @UseCase('UC-OSO-02', 'CentralAdministrator')
  @Doc('UC-OSO-02', 'Generate the operational report for a period; format=csv downloads it as a file', 'Super Admin')
  @ApiQuery({ name: 'from', required: true, schema: openApiSchema(reportSchema.shape.from) })
  @ApiQuery({ name: 'to', required: true, schema: openApiSchema(reportSchema.shape.to) })
  @ApiQuery({ name: 'format', required: false, schema: openApiSchema(reportSchema.shape.format) })
  @ApiProduces('application/json', 'text/csv')
  async report(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>, @Res({ passthrough: true }) res: Response) {
    const report = await this.reports.generateOperationalReport(caller, query);
    res.setHeader('Cache-Control', 'no-store');
    if (query.format !== 'csv' || report.csv === undefined) return report;
    const day = (d: Date) => d.toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="wahrden-operational-report-${day(report.period.from)}-to-${day(report.period.to)}.csv"`);
    return report.csv;
  }
}
