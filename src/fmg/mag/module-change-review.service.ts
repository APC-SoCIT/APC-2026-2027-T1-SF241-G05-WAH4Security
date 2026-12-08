import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { availabilityStatus } from './module-availability.service';

export const reviewSchema = z
  .object({
    requestId: uuid(),
    decision: z.enum(['Approved', 'ModifiedApproved', 'Rejected']),
    /** ModifiedApproved only: the status the reviewer approves instead (must differ from the requested one). */
    approvedStatus: availabilityStatus.optional(),
    note: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

@Injectable()
export class ModuleChangeReviewService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-05 Review Facility Module Change Request. Actor: WAH Central Administrator.
   *
   * Approved (approved status = requested), ModifiedApproved (a different approved status) or
   * Rejected. The reviewer cannot be the requester. Reviewing ONLY changes the request (rule 2):
   * availability changes through UC-FMG-03 with `sourceRequestId`. The decision is a conditional
   * update (`WHERE status = 'Pending'`), so a decided request is never overwritten.
   */
  reviewFacilityModuleChangeRequest(caller: UserCaller, input: unknown): Promise<{ requestId: string; status: string; approvedStatus: string | null }> {
    return runUseCase<{ requestId: string; status: string; approvedStatus: string | null }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-FMG-05',
        action: 'ReviewFacilityModuleChangeRequest',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'module_change_request', id: rawId(input, 'requestId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(reviewSchema, input);
        // Frontend (chk_gr_reason_required): a reason is required to approve with changes or reject.
        if (cmd.decision !== 'Approved' && !cmd.note) throw invalid('ReasonRequired', ['note']);

        const req = await tx
          .selectFrom('module_change_requests')
          .select(['id', 'facility_id', 'module_id', 'requested_status', 'requested_by', 'status'])
          .where('id', '=', cmd.requestId)
          .executeTakeFirst();
        if (!req) throw notFound('RequestNotFound');
        ctx.setActor({ type: 'User', id: actor.userId }, req.facility_id);
        if (req.requested_by === actor.userId) throw forbidden('ReviewerIsRequester');
        if (req.status !== 'Pending') throw conflict('RequestNoLongerPending');

        let approved: 'Enabled' | 'Disabled' | 'Removed' | null = null;
        if (cmd.decision === 'ModifiedApproved') {
          if (!cmd.approvedStatus) throw invalid('ApprovedStatusRequired', ['approvedStatus']);
          if (cmd.approvedStatus === req.requested_status) throw invalid('UseApprovedInstead', ['approvedStatus']);
          approved = cmd.approvedStatus;
        } else {
          if (cmd.approvedStatus) throw invalid('ApprovedStatusOnlyWithModifiedApproved', ['approvedStatus']);
          if (cmd.decision === 'Approved') approved = req.requested_status as 'Enabled' | 'Disabled' | 'Removed';
        }

        const decided = await tx
          .updateTable('module_change_requests')
          .set({ status: cmd.decision, approved_status: approved, reviewed_by: actor.userId, reviewed_at: sql`now()`, reviewer_note: cmd.note ?? null })
          .where('id', '=', req.id)
          .where('status', '=', 'Pending')
          .returning(['id', 'status', 'approved_status', 'reviewed_by', 'reviewed_at', 'reviewer_note'])
          .executeTakeFirst();
        if (!decided) throw conflict('RequestNoLongerPending');

        return {
          result: { requestId: req.id, status: decided.status, approvedStatus: decided.approved_status },
          audit: {
            target: { type: 'module_change_request', id: req.id, module_id: req.module_id },
            facility_id: req.facility_id,
            session_id: actor.sessionId,
            request_id: req.id,
            before: { status: req.status, requested_status: req.requested_status },
            after: decided,
          },
        };
      },
    );
  }
}
