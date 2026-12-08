import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { cancelPendingRequest } from '../../common/use-case/cancel-request';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { requireActive } from './catalog-checks';

const ids = z.array(uuid()).max(50).default([]);

export const submitSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).email(),
    displayName: z.string().trim().min(1).max(200),
    roleIds: ids,
    permissionIds: ids,
    reason: z.string().trim().min(1).max(2000).optional(),
  })
  .strict();

export const cancelSchema = z.object({ requestId: uuid() }).strict();

@Injectable()
export class OnboardingRequestService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-AGA-03 Request Facility User Onboarding. Actor: Facility Administrator, for their own
   * facility only (taken from their administrative assignment; the input has no facility field).
   *
   * Records one Pending Onboarding request for one person: a CreateUser item (email, display name)
   * plus the requested roles (AddRole) and permissions (GrantPermission). Requests are how a
   * Facility Administrator asks for anything outside their allowlist, so the allowlist is not
   * applied here; roles and permissions must exist and be active. Submitting creates no account
   * and grants no access (rule 2). Whether the email already has a WAHrden account is never
   * checked or revealed; a second Pending request for the same email at the facility is refused.
   */
  requestFacilityUserOnboarding(caller: UserCaller, input: unknown): Promise<{ requestId: string }> {
    return runUseCase<{ requestId: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-03',
        action: 'RequestFacilityUserOnboarding',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'access_request', id: null },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'FacilityAdministrator');
        const facilityId = actor.adminFacilityId!;
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        const cmd = parseInput(submitSchema, input);
        const roleIds = [...new Set(cmd.roleIds)];
        const permissionIds = [...new Set(cmd.permissionIds)];
        await requireActive(tx, 'roles', roleIds, 'Role');
        await requireActive(tx, 'permissions', permissionIds, 'Permission');

        // Serialise submissions per facility so the duplicate check below cannot race.
        await tx.selectFrom('facilities').select('id').where('id', '=', facilityId).forUpdate().executeTakeFirstOrThrow();
        const duplicate = await tx
          .selectFrom('access_requests as r')
          .innerJoin('access_request_items as i', 'i.request_id', 'r.id')
          .select('r.id')
          .where('r.facility_id', '=', facilityId)
          .where('r.request_type', '=', 'Onboarding')
          .where('r.status', '=', 'Pending')
          .where('i.action', '=', 'CreateUser')
          .where('i.proposed_email', '=', cmd.email)
          .executeTakeFirst();
        if (duplicate) throw conflict('DuplicatePendingRequest');

        const request = await tx
          .insertInto('access_requests')
          .values({ facility_id: facilityId, request_type: 'Onboarding', requested_by: actor.userId, reason: cmd.reason ?? null })
          .returning(['id', 'status', 'submitted_at'])
          .executeTakeFirstOrThrow();
        const items = await tx
          .insertInto('access_request_items')
          .values([
            { request_id: request.id, action: 'CreateUser', proposed_email: cmd.email, proposed_display_name: cmd.displayName },
            ...roleIds.map((role_id) => ({ request_id: request.id, action: 'AddRole' as const, role_id })),
            ...permissionIds.map((permission_id) => ({ request_id: request.id, action: 'GrantPermission' as const, permission_id })),
          ])
          .returning(['id', 'action', 'role_id', 'permission_id'])
          .execute();

        return {
          result: { requestId: request.id },
          audit: {
            target: { type: 'access_request', id: request.id },
            facility_id: facilityId,
            session_id: actor.sessionId,
            request_id: request.id,
            before: null,
            after: { ...request, request_type: 'Onboarding', proposed_email: cmd.email, items },
          },
        };
      },
    );
  }

  /**
   * UC-AGA-03, cancel: the Facility Admin who submitted a Pending request withdraws it (frontend
   * "Cancel the request"). Nothing else changes; the request stays on record as Cancelled.
   */
  cancelFacilityUserOnboardingRequest(caller: UserCaller, input: unknown): Promise<{ requestId: string; status: 'Cancelled' }> {
    return runUseCase<{ requestId: string; status: 'Cancelled' }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-03',
        action: 'CancelFacilityUserOnboardingRequest',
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
          if (row.facility_id !== actor.adminFacilityId || row.request_type !== 'Onboarding') throw notFound('RequestNotFound');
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
