import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { requireActive } from './catalog-checks';

const ids = z.array(uuid()).max(50).default([]);

const reviewerItem = z.discriminatedUnion('action', [
  z.object({ action: z.literal('AddRole'), roleId: uuid() }).strict(),
  z.object({ action: z.literal('GrantPermission'), permissionId: uuid() }).strict(),
]);

export const reviewSchema = z
  .object({
    requestId: uuid(),
    decision: z.enum(['Approved', 'ModifiedApproved', 'Rejected']),
    note: z.string().trim().min(1).max(2000).optional(),
    /** ModifiedApproved only: requested items to drop (kept, with included = false). */
    excludeItemIds: ids,
    /** ModifiedApproved only: items the reviewer adds (origin 'Reviewer'). */
    addItems: z.array(reviewerItem).max(50).default([]),
  })
  .strict();

type ItemView = { id: string; origin: string; included: boolean; action: string; role_id: string | null; permission_id: string | null; proposed_email: string | null };

@Injectable()
export class OnboardingReviewService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-AGA-04 Review Facility User Onboarding Request. Actor: WAH Central Administrator.
   *
   * Decides a Pending Onboarding request: Approved, ModifiedApproved or Rejected (decision 9).
   * ModifiedApproved keeps the original items (dropped ones get included = false) alongside the
   * reviewer's added items, and needs at least one modification; the CreateUser item cannot be
   * dropped. Approved and Rejected take no modifications. The reviewer cannot be the requester.
   *
   * Reviewing ONLY changes the request (rule 2): it never creates the account or grants access.
   * Fulfilment is a separate UC-IAL-01 / UC-AGA-02 call with `sourceRequestId`. The decision is a
   * conditional update (`WHERE status = 'Pending'`), so a request decided meanwhile is never
   * overwritten: the second reviewer gets `RequestNoLongerPending`.
   */
  reviewFacilityUserOnboardingRequest(caller: UserCaller, input: unknown): Promise<{ requestId: string; status: string }> {
    return runUseCase<{ requestId: string; status: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-04',
        action: 'ReviewFacilityUserOnboardingRequest',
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
          .select(['id', 'facility_id', 'request_type', 'requested_by', 'status', 'reviewed_by', 'reviewed_at', 'reviewer_note'])
          .where('id', '=', cmd.requestId)
          .executeTakeFirst();
        if (!req) throw notFound('RequestNotFound');
        ctx.setActor({ type: 'User', id: actor.userId }, req.facility_id);
        if (req.request_type !== 'Onboarding') throw invalid('WrongRequestType', ['requestId']);
        if (req.requested_by === actor.userId) throw forbidden('ReviewerIsRequester');
        if (req.status !== 'Pending') throw conflict('RequestNoLongerPending');

        const modified = cmd.excludeItemIds.length > 0 || cmd.addItems.length > 0;
        if (cmd.decision === 'ModifiedApproved' && !modified) throw invalid('ModificationRequired', ['excludeItemIds', 'addItems']);
        if (cmd.decision !== 'ModifiedApproved' && modified) throw invalid('ModificationsOnlyWithModifiedApproved', ['excludeItemIds', 'addItems']);

        const itemsBefore = await this.items(tx, req.id);

        // The decisive, conditional status change (rule: never overwrite a decided request).
        const decided = await tx
          .updateTable('access_requests')
          .set({ status: cmd.decision, reviewed_by: actor.userId, reviewed_at: sql`now()`, reviewer_note: cmd.note ?? null })
          .where('id', '=', req.id)
          .where('status', '=', 'Pending')
          .returning(['id', 'status', 'reviewed_by', 'reviewed_at', 'reviewer_note'])
          .executeTakeFirst();
        if (!decided) throw conflict('RequestNoLongerPending');

        if (cmd.decision === 'ModifiedApproved') {
          const byId = new Map(itemsBefore.map((i) => [i.id, i]));
          for (const id of new Set(cmd.excludeItemIds)) {
            const item = byId.get(id);
            if (!item) throw invalid('ItemNotInRequest', ['excludeItemIds']);
            if (item.action === 'CreateUser') throw invalid('CannotExcludeCreateUser', ['excludeItemIds']);
          }
          if (cmd.excludeItemIds.length) {
            await tx.updateTable('access_request_items').set({ included: false }).where('request_id', '=', req.id).where('id', 'in', cmd.excludeItemIds).execute();
          }

          const stillIncluded = new Set(
            itemsBefore.filter((i) => !cmd.excludeItemIds.includes(i.id)).map((i) => `${i.action}:${i.role_id ?? i.permission_id ?? ''}`),
          );
          const added = new Set<string>();
          for (const it of cmd.addItems) {
            const key = it.action === 'AddRole' ? `AddRole:${it.roleId}` : `GrantPermission:${it.permissionId}`;
            if (stillIncluded.has(key) || added.has(key)) throw invalid('DuplicateItem', ['addItems']);
            added.add(key);
          }
          const addRoles = cmd.addItems.flatMap((i) => (i.action === 'AddRole' ? [i.roleId] : []));
          const addPerms = cmd.addItems.flatMap((i) => (i.action === 'GrantPermission' ? [i.permissionId] : []));
          await requireActive(tx, 'roles', addRoles, 'Role');
          await requireActive(tx, 'permissions', addPerms, 'Permission');
          if (cmd.addItems.length) {
            await tx
              .insertInto('access_request_items')
              .values([
                ...addRoles.map((role_id) => ({ request_id: req.id, origin: 'Reviewer' as const, action: 'AddRole' as const, role_id })),
                ...addPerms.map((permission_id) => ({ request_id: req.id, origin: 'Reviewer' as const, action: 'GrantPermission' as const, permission_id })),
              ])
              .execute();
          }
        }

        return {
          result: { requestId: req.id, status: decided.status },
          audit: {
            target: { type: 'access_request', id: req.id },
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

  private items(tx: Tx, requestId: string): Promise<ItemView[]> {
    return tx
      .selectFrom('access_request_items')
      .select(['id', 'origin', 'included', 'action', 'role_id', 'permission_id', 'proposed_email'])
      .where('request_id', '=', requestId)
      .orderBy('created_at')
      .orderBy('id')
      .execute();
  }
}
