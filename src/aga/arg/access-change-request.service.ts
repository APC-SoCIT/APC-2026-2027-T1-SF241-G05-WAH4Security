import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { cancelPendingRequest } from '../../common/use-case/cancel-request';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { accessChangeItem, checkAccessChangeItems, itemRow } from './access-change-items';

export const requestSchema = z
  .object({
    userId: uuid(),
    items: z.array(accessChangeItem).min(1).max(50),
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

export const cancelSchema = z.object({ requestId: uuid() }).strict();

@Injectable()
export class AccessChangeRequestService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-AGA-05 Request Facility User Access Change. Actor: Facility Administrator, for their own
   * facility only (from their administrative assignment; the input has no facility field).
   *
   * Records a Pending AccessChange request for ONE user already assigned at that facility: any mix
   * of AddRole, RemoveRole, GrantPermission, RevokePermission and RemoveOverride. This is how a
   * Facility Administrator asks for anything outside their allowlist and for every removal
   * (decision 14, interim add-only direct access). Submitting changes nothing (rule 2).
   *
   * Refused: a user not assigned at the facility (the same answer whether or not the user exists,
   * so other facilities' people are not revealed), their own access, an administrator's access
   * (TODO(open-question), mirrors UC-AGA-02), items that do not fit the user's current access,
   * and a second Pending AccessChange request for the same user at the facility.
   */
  requestFacilityUserAccessChange(caller: UserCaller, input: unknown): Promise<{ requestId: string }> {
    return runUseCase<{ requestId: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-05',
        action: 'RequestFacilityUserAccessChange',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'user', id: rawId(input, 'userId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'FacilityAdministrator');
        const facilityId = actor.adminFacilityId!;
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        const cmd = parseInput(requestSchema, input);
        if (cmd.userId === actor.userId) throw forbidden('CannotRequestOwnAccessChange');

        // Serialise submissions per facility so the duplicate check cannot race.
        await tx.selectFrom('facilities').select('id').where('id', '=', facilityId).forUpdate().executeTakeFirstOrThrow();
        const uf = await tx
          .selectFrom('user_facilities as uf')
          .innerJoin('users as u', 'u.id', 'uf.user_id')
          .select(['uf.id', 'u.status'])
          .where('uf.user_id', '=', cmd.userId)
          .where('uf.facility_id', '=', facilityId)
          .where('uf.status', '=', 'Active')
          .executeTakeFirst();
        if (!uf) throw notFound('UserNotAssignedToFacility');
        if (uf.status === 'Deactivated') throw conflict('UserDeactivated');
        const isAdmin = await tx.selectFrom('administrative_assignments').select('id').where('user_id', '=', cmd.userId).where('revoked_at', 'is', null).executeTakeFirst();
        if (isAdmin) throw forbidden('TargetIsAdministrator');

        await checkAccessChangeItems(tx, uf.id, cmd.items);

        const duplicate = await tx
          .selectFrom('access_requests as r')
          .innerJoin('access_request_items as i', 'i.request_id', 'r.id')
          .select('r.id')
          .where('r.facility_id', '=', facilityId)
          .where('r.request_type', '=', 'AccessChange')
          .where('r.status', '=', 'Pending')
          .where('i.target_user_id', '=', cmd.userId)
          .executeTakeFirst();
        if (duplicate) throw conflict('DuplicatePendingRequest');

        const request = await tx
          .insertInto('access_requests')
          .values({ facility_id: facilityId, request_type: 'AccessChange', requested_by: actor.userId, reason: cmd.reason ?? null })
          .returning(['id', 'status', 'submitted_at'])
          .executeTakeFirstOrThrow();
        const items = await tx
          .insertInto('access_request_items')
          .values(cmd.items.map((i) => ({ request_id: request.id, target_user_id: cmd.userId, ...itemRow(i) })))
          .returning(['id', 'action', 'role_id', 'permission_id'])
          .execute();

        return {
          result: { requestId: request.id },
          audit: {
            target: { type: 'access_request', id: request.id, user_id: cmd.userId },
            facility_id: facilityId,
            session_id: actor.sessionId,
            request_id: request.id,
            before: null,
            after: { ...request, request_type: 'AccessChange', target_user_id: cmd.userId, items },
          },
        };
      },
    );
  }

  /**
   * UC-AGA-05, cancel: the Facility Admin who submitted a Pending request withdraws it (frontend
   * "Cancel the request"). Nothing else changes; the request stays on record as Cancelled.
   */
  cancelFacilityUserAccessChangeRequest(caller: UserCaller, input: unknown): Promise<{ requestId: string; status: 'Cancelled' }> {
    return runUseCase<{ requestId: string; status: 'Cancelled' }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-05',
        action: 'CancelFacilityUserAccessChangeRequest',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'access_request', id: rawId(input, 'requestId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'FacilityAdministrator');
        ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
        const cmd = parseInput(cancelSchema, input);
        const r = await cancelPendingRequest(tx, 'access_requests', cmd.requestId, actor.userId, (row) => {
          if (row.facility_id !== actor.adminFacilityId || row.request_type !== 'AccessChange') throw notFound('RequestNotFound');
        });
        return {
          result: { requestId: cmd.requestId, status: 'Cancelled' },
          audit: {
            target: { type: 'access_request', id: cmd.requestId },
            facility_id: r.facilityId,
            session_id: actor.sessionId,
            request_id: cmd.requestId,
            before: r.before,
            after: r.after,
          },
        };
      },
    );
  }
}
