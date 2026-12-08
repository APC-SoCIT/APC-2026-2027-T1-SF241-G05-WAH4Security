import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { accessChangeItem, checkAccessChangeItems, itemKey, itemRow } from './access-change-items';

const ids = z.array(uuid()).max(50).default([]);

export const reviewSchema = z
  .object({
    requestId: uuid(),
    decision: z.enum(['Approved', 'ModifiedApproved', 'Rejected']),
    note: z.string().trim().min(1).max(2000).optional(),
    /** ModifiedApproved only: requested items to drop (kept, with included = false). */
    excludeItemIds: ids,
    /** ModifiedApproved only: items the reviewer adds (origin 'Reviewer'), for the same user. */
    addItems: z.array(accessChangeItem).max(50).default([]),
  })
  .strict();

@Injectable()
export class AccessChangeReviewService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-AGA-06 Review Facility User Access Change Request. Actor: WAH Central Administrator.
   *
   * Decides a Pending AccessChange request: Approved, ModifiedApproved or Rejected (decision 9).
   * ModifiedApproved keeps the requested items (dropped ones get included = false) alongside the
   * reviewer's added items, needs at least one modification and must leave at least one item.
   * Reviewer items are checked against the user's current access like requested ones. Approved and
   * Rejected take no modifications. The reviewer cannot be the requester.
   *
   * Reviewing ONLY changes the request (rule 2); the access changes through UC-AGA-02 with
   * `sourceRequestId`. The decision is a conditional update (`WHERE status = 'Pending'`), so a
   * request decided meanwhile is never overwritten.
   */
  reviewFacilityUserAccessChangeRequest(caller: UserCaller, input: unknown): Promise<{ requestId: string; status: string }> {
    return runUseCase<{ requestId: string; status: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-06',
        action: 'ReviewFacilityUserAccessChangeRequest',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'access_request', id: rawId(input, 'requestId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(reviewSchema, input);
        // Frontend (chk_gr_reason_required): a reason is required to approve with changes or reject.
        if (cmd.decision !== 'Approved' && !cmd.note) throw invalid('ReasonRequired', ['note']);

        const req = await tx
          .selectFrom('access_requests')
          .select(['id', 'facility_id', 'request_type', 'requested_by', 'status'])
          .where('id', '=', cmd.requestId)
          .executeTakeFirst();
        if (!req) throw notFound('RequestNotFound');
        ctx.setActor({ type: 'User', id: actor.userId }, req.facility_id);
        if (req.request_type !== 'AccessChange') throw invalid('WrongRequestType', ['requestId']);
        if (req.requested_by === actor.userId) throw forbidden('ReviewerIsRequester');
        if (req.status !== 'Pending') throw conflict('RequestNoLongerPending');

        const modified = cmd.excludeItemIds.length > 0 || cmd.addItems.length > 0;
        if (cmd.decision === 'ModifiedApproved' && !modified) throw invalid('ModificationRequired', ['excludeItemIds', 'addItems']);
        if (cmd.decision !== 'ModifiedApproved' && modified) throw invalid('ModificationsOnlyWithModifiedApproved', ['excludeItemIds', 'addItems']);

        const itemsBefore = await this.items(tx, req.id);
        const targetUserId = itemsBefore[0]!.target_user_id!;

        const decided = await tx
          .updateTable('access_requests')
          .set({ status: cmd.decision, reviewed_by: actor.userId, reviewed_at: sql`now()`, reviewer_note: cmd.note ?? null })
          .where('id', '=', req.id)
          .where('status', '=', 'Pending')
          .returning(['id', 'status', 'reviewed_by', 'reviewed_at', 'reviewer_note'])
          .executeTakeFirst();
        if (!decided) throw conflict('RequestNoLongerPending');

        if (cmd.decision === 'ModifiedApproved') {
          const excluded = new Set(cmd.excludeItemIds);
          const ownIds = new Set(itemsBefore.map((i) => i.id));
          if ([...excluded].some((id) => !ownIds.has(id))) throw invalid('ItemNotInRequest', ['excludeItemIds']);
          const remaining = itemsBefore.filter((i) => !excluded.has(i.id));
          if (remaining.length + cmd.addItems.length === 0) throw invalid('NoItemsLeft', ['excludeItemIds']);
          if (excluded.size) {
            await tx.updateTable('access_request_items').set({ included: false }).where('request_id', '=', req.id).where('id', 'in', [...excluded]).execute();
          }
          if (cmd.addItems.length) {
            const uf = await tx
              .selectFrom('user_facilities')
              .select('id')
              .where('user_id', '=', targetUserId)
              .where('facility_id', '=', req.facility_id)
              .where('status', '=', 'Active')
              .executeTakeFirst();
            if (!uf) throw conflict('UserNoLongerAssignedToFacility');
            const known = new Set(remaining.map((i) => itemKey(i.action, i.role_id ?? i.permission_id)));
            await checkAccessChangeItems(tx, uf.id, cmd.addItems, known);
            await tx
              .insertInto('access_request_items')
              .values(cmd.addItems.map((i) => ({ request_id: req.id, origin: 'Reviewer' as const, target_user_id: targetUserId, ...itemRow(i) })))
              .execute();
          }
        }

        return {
          result: { requestId: req.id, status: decided.status },
          audit: {
            target: { type: 'access_request', id: req.id, user_id: targetUserId },
            facility_id: req.facility_id,
            session_id: actor.sessionId,
            request_id: req.id,
            before: { status: req.status, items: itemsBefore },
            after: { ...decided, items: await this.items(tx, req.id) },
          },
        };
      },
    );
  }

  private items(tx: Tx, requestId: string) {
    return tx
      .selectFrom('access_request_items')
      .select(['id', 'origin', 'included', 'action', 'target_user_id', 'role_id', 'permission_id'])
      .where('request_id', '=', requestId)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
  }
}
