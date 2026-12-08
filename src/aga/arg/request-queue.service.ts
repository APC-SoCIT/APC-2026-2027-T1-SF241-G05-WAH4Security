import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import type { RequestStatus } from '../../common/database/db.types';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { forbidden } from '../../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../../common/use-case/run-use-case';

const KINDS = ['Onboarding', 'AccessChange', 'ModuleChange'] as const;
export const listSchema = z
  .object({
    kind: z.enum(KINDS).optional(),
    status: z.enum(['Pending', 'Approved', 'ModifiedApproved', 'Rejected', 'Cancelled']).optional(),
    facilityId: uuid().optional(),
    /** Approved / ModifiedApproved requests not yet carried out (frontend "Apply change"). */
    awaitingFulfilment: z.boolean().optional(),
    limit: z.number().int().min(1).max(200).default(25),
    offset: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export interface QueueEntry {
  id: string;
  kind: (typeof KINDS)[number];
  facilityId: string;
  facilityName: string;
  requestedBy: string;
  status: RequestStatus;
  reason: string | null;
  submittedAt: Date;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  reviewerNote: string | null;
  fulfilledAt: Date | null;
  cancelledAt: Date | null;
  /** Module change requests only. */
  moduleId: string | null;
  requestedStatus: string | null;
  approvedStatus: string | null;
}

/**
 * The governance request queue behind the portal's Approvals page (frontend "Access review"): the
 * three request kinds in one list, filtered by kind, status, facility and "awaiting fulfilment",
 * oldest first, with paging. Supporting read for the review use cases (UC-AGA-04, UC-AGA-06,
 * UC-FMG-05; refusals are audited as UC-AGA-04). Super Admin: every facility. Facility Admin:
 * their own facility's requests (to follow and cancel them).
 */
@Injectable()
export class RequestQueueService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  listGovernanceRequests(caller: UserCaller, input: unknown = {}): Promise<{ total: number; requests: QueueEntry[] }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-AGA-04', action: 'ListGovernanceRequests', actor: { type: 'User', id: caller.userId }, client: caller.client },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
        const q = parseInput(listSchema, input);
        let facilityId = q.facilityId ?? null;
        if (kind === 'FacilityAdministrator') {
          if (facilityId && facilityId !== actor.adminFacilityId) throw forbidden('WrongFacility');
          facilityId = actor.adminFacilityId;
        }
        const access = tx
          .selectFrom('access_requests')
          .select([
            'id', sql<string>`request_type::text`.as('kind'), 'facility_id', 'requested_by', 'status', 'reason', 'submitted_at', 'reviewed_by', 'reviewed_at',
            'reviewer_note', 'fulfilled_at', 'cancelled_at', sql<string | null>`NULL::uuid`.as('module_id'), sql<string | null>`NULL::text`.as('requested_status'),
            sql<string | null>`NULL::text`.as('approved_status'),
          ]);
        const modules = tx
          .selectFrom('module_change_requests')
          .select([
            'id', sql<string>`'ModuleChange'`.as('kind'), 'facility_id', 'requested_by', 'status', 'reason', 'submitted_at', 'reviewed_by', 'reviewed_at',
            'reviewer_note', 'fulfilled_at', 'cancelled_at', 'module_id', sql<string | null>`requested_status::text`.as('requested_status'),
            sql<string | null>`approved_status::text`.as('approved_status'),
          ]);
        let all = tx.selectFrom(access.unionAll(modules).as('r')).innerJoin('facilities as f', 'f.id', 'r.facility_id');
        if (q.kind) all = all.where('r.kind', '=', q.kind);
        if (q.status) all = all.where('r.status', '=', q.status);
        if (facilityId) all = all.where('r.facility_id', '=', facilityId);
        if (q.awaitingFulfilment) all = all.where('r.status', 'in', ['Approved', 'ModifiedApproved']).where('r.fulfilled_at', 'is', null);
        const { total } = await all.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow();
        const rows = await all.selectAll('r').select('f.name as facility_name').orderBy('r.submitted_at').orderBy('r.id').limit(q.limit).offset(q.offset).execute();
        return {
          readOnly: {
            total,
            requests: rows.map((r) => ({
              id: r.id,
              kind: r.kind as QueueEntry['kind'],
              facilityId: r.facility_id,
              facilityName: r.facility_name,
              requestedBy: r.requested_by,
              status: r.status,
              reason: r.reason,
              submittedAt: r.submitted_at,
              reviewedBy: r.reviewed_by,
              reviewedAt: r.reviewed_at,
              reviewerNote: r.reviewer_note,
              fulfilledAt: r.fulfilled_at,
              cancelledAt: r.cancelled_at,
              moduleId: r.module_id,
              requestedStatus: r.requested_status,
              approvedStatus: r.approved_status,
            })),
          },
        };
      },
    );
  }
}
