import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AUDIT_SEVERITIES } from '../common/audit/audit-severity';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database } from '../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { forbidden, invalid } from '../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../common/use-case/run-use-case';
import { AUDIT_QUERY, type AuditCoverage, type AuditPage, type AuditQuery } from './audit-query';
import { type OperationalSnapshot, readOperationalSnapshot } from './operational-snapshot';

const DAY = 24 * 60 * 60 * 1000;
export const useCaseCode = z.string().regex(/^UC-(IAL|ASS|AGA|FMG|OSO)-\d{2}$/);

export const reviewSchema = z
  .object({
    /** Audit-trail search. Defaults to the last 7 days, newest first. */
    audit: z
      .object({
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
        useCase: useCaseCode.optional(),
        outcome: z.enum(['Success', 'Denied', 'Failure']).optional(),
        actorUserId: uuid().optional(),
        facilityId: uuid().optional(),
        /** Portal audit log filters. */
        severity: z.enum(AUDIT_SEVERITIES).optional(),
        wahGroup: z.enum(['WAH4C', 'WAH4H']).optional(),
        limit: z.number().int().min(1).max(200).default(50),
        cursor: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/).optional(),
      })
      .strict()
      .default({ limit: 50 }),
  })
  .strict();

export interface OversightReview {
  /** Ecosystem-wide counts: Super Admin only (null for a Facility Admin). */
  snapshot: OperationalSnapshot | null;
  audit: AuditPage & { from: Date; to: Date; coverage: AuditCoverage };
}

@Injectable()
export class OversightReviewService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(AUDIT_QUERY) private readonly auditQuery: AuditQuery,
  ) {}

  /**
   * UC-OSO-01 Review Operational & Security Information. Actors: Super Admin (WAH Central
   * Administrator), and a Facility Admin for their OWN facility's audit log only (client answer,
   * 7 Dec 2026, replacing the C8 interim rule): their facility filter is forced from their scope,
   * another facility is refused, and they get no ecosystem-wide snapshot.
   *
   * Returns the current operational snapshot (accounts, locks, live sessions, facilities, module
   * availability, open requests, service credentials, audit backlog; counts only) and one page of
   * the audit trail, filtered by period, use case, outcome, actor or facility.
   *
   * INTERIM (TODO(audit-mongo)): the audit trail is read from the Postgres outbox, which holds
   * Success records only. Denied/Failure records and UC-AGA-07 decisions are missing until
   * MongoDB exists; `audit.coverage` says so on every result.
   * The review itself is audited (filters and number of records returned, never their content).
   */
  reviewOperationalAndSecurityInformation(caller: UserCaller, input: unknown = {}): Promise<OversightReview> {
    return runUseCase<OversightReview>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-OSO-01',
        action: 'ReviewOperationalAndSecurityInformation',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'operations', id: null },
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const q = parseInput(reviewSchema, input).audit;
        if (kind === 'FacilityAdministrator') {
          if (q.facilityId && q.facilityId !== actor.adminFacilityId) throw forbidden('WrongFacility');
          q.facilityId = actor.adminFacilityId!;
        }
        const to = q.to ?? new Date();
        const from = q.from ?? new Date(to.getTime() - 7 * DAY);
        if (from >= to) throw invalid('InvalidPeriod', ['audit.from', 'audit.to']);

        const snapshot = kind === 'CentralAdministrator' ? await readOperationalSnapshot(tx) : null;
        const filter = { from, to, useCaseCode: q.useCase, outcome: q.outcome, actorUserId: q.actorUserId, facilityId: q.facilityId, severity: q.severity, wahGroup: q.wahGroup };
        const page = await this.auditQuery.search(filter, { limit: q.limit, cursor: q.cursor });
        return {
          result: { snapshot, audit: { ...page, from, to, coverage: this.auditQuery.coverage } },
          audit: {
            target: { type: 'operations', id: null },
            session_id: actor.sessionId,
            after: { filter: { ...filter, limit: q.limit, cursor: q.cursor ?? null }, returned: page.records.length, source: this.auditQuery.coverage.source },
          },
        };
      },
    );
  }
}
