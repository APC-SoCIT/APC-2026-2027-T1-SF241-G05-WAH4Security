import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { cancelPendingRequest } from '../../common/use-case/cancel-request';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { availabilityStatus } from './module-availability.service';

export const requestSchema = z
  .object({ moduleId: uuid(), requestedStatus: availabilityStatus, /** Required: frontend "Tell us why". */ reason: z.string().trim().min(1).max(2000) })
  .strict();

export const cancelSchema = z.object({ requestId: uuid() }).strict();

@Injectable()
export class ModuleChangeRequestService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-04 Request Facility Module Change. Actor: Facility Administrator, for their own facility
   * only (from their administrative assignment; the input has no facility field).
   *
   * Records a Pending module change request. Submitting changes nothing (rule 2): module
   * availability only changes through UC-FMG-03. Refused when the module already has the requested
   * status there (a module never configured counts as not available, so only Enabled can be asked
   * for), or when a Pending request for the same module at the facility already exists.
   */
  requestFacilityModuleChange(caller: UserCaller, input: unknown): Promise<{ requestId: string }> {
    return runUseCase<{ requestId: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-FMG-04',
        action: 'RequestFacilityModuleChange',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'module_change_request', id: null },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'FacilityAdministrator');
        const facilityId = actor.adminFacilityId!;
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        const cmd = parseInput(requestSchema, input);

        const mod = await tx.selectFrom('modules').select('active').where('id', '=', cmd.moduleId).executeTakeFirst();
        if (!mod) throw notFound('ModuleNotFound');
        if (!mod.active) throw conflict('ModuleInactive');

        // Serialise submissions per facility so the duplicate check cannot race.
        await tx.selectFrom('facilities').select('id').where('id', '=', facilityId).forUpdate().executeTakeFirstOrThrow();
        const current = await tx
          .selectFrom('facility_modules')
          .select('status')
          .where('facility_id', '=', facilityId)
          .where('module_id', '=', cmd.moduleId)
          .executeTakeFirst();
        if (current ? current.status === cmd.requestedStatus : cmd.requestedStatus !== 'Enabled') throw conflict('AlreadyInRequestedStatus');
        const pending = await tx
          .selectFrom('module_change_requests')
          .select('id')
          .where('facility_id', '=', facilityId)
          .where('module_id', '=', cmd.moduleId)
          .where('status', '=', 'Pending')
          .executeTakeFirst();
        if (pending) throw conflict('DuplicatePendingRequest');

        const after = await tx
          .insertInto('module_change_requests')
          .values({ facility_id: facilityId, module_id: cmd.moduleId, requested_status: cmd.requestedStatus, requested_by: actor.userId, reason: cmd.reason })
          .returning(['id', 'module_id', 'requested_status', 'status', 'reason', 'submitted_at'])
          .executeTakeFirstOrThrow();
        return {
          result: { requestId: after.id },
          audit: {
            target: { type: 'module_change_request', id: after.id },
            facility_id: facilityId,
            session_id: actor.sessionId,
            request_id: after.id,
            before: { current_status: current?.status ?? null },
            after,
          },
        };
      },
    );
  }

  /**
   * UC-FMG-04, cancel: the Facility Admin who submitted a Pending request withdraws it (frontend
   * "Cancel the request"). Nothing else changes; the request stays on record as Cancelled.
   */
  cancelFacilityModuleChangeRequest(caller: UserCaller, input: unknown): Promise<{ requestId: string; status: 'Cancelled' }> {
    return runUseCase<{ requestId: string; status: 'Cancelled' }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-FMG-04',
        action: 'CancelFacilityModuleChangeRequest',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'module_change_request', id: rawId(input, 'requestId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'FacilityAdministrator');
        ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
        const cmd = parseInput(cancelSchema, input);
        const r = await cancelPendingRequest(tx, 'module_change_requests', cmd.requestId, actor.userId, (row) => {
          if (row.facility_id !== actor.adminFacilityId) throw notFound('RequestNotFound');
        });
        return {
          result: { requestId: cmd.requestId, status: 'Cancelled' },
          audit: {
            target: { type: 'module_change_request', id: cmd.requestId },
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
