import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';

export const availabilityStatus = z.enum(['Enabled', 'Disabled', 'Removed']);

const configureSchema = z
  .object({
    facilityId: uuid(),
    moduleId: uuid(),
    status: availabilityStatus,
    /** Fulfils an Approved / ModifiedApproved module change request (rule 2). */
    sourceRequestId: uuid().optional(),
  })
  .strict();

export interface ModuleAvailabilityConfigured {
  facilityId: string;
  moduleId: string;
  status: 'Enabled' | 'Disabled' | 'Removed';
  fulfilledRequestId: string | null;
}

@Injectable()
export class ModuleAvailabilityService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-03 Configure Facility Module Availability. Actor: WAH Central Administrator.
   *
   * Sets one module's availability at one facility (Enabled / Disabled / Removed), independent of
   * roles. Every change is kept in `facility_module_history` by a database trigger. A permission
   * tied to a module is denied (UC-AGA-07) wherever that module is not Enabled.
   *
   * Only an active module can be Enabled, and only at an Active facility.
   *
   * With `sourceRequestId`: the module change request must be Approved or ModifiedApproved, not yet
   * fulfilled, for this facility and module, and `status` must equal its approved status. It is
   * marked fulfilled (fulfilled_at / fulfilled_by) once, in the same transaction.
   */
  configureFacilityModuleAvailability(caller: UserCaller, input: unknown): Promise<ModuleAvailabilityConfigured> {
    return runUseCase<ModuleAvailabilityConfigured>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-FMG-03',
        action: 'ConfigureFacilityModuleAvailability',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'facility_module', id: rawId(input, 'moduleId') },
        facilityId: rawId(input, 'facilityId'),
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(configureSchema, input);

        const facility = await tx.selectFrom('facilities').select('status').where('id', '=', cmd.facilityId).executeTakeFirst();
        if (!facility) throw notFound('FacilityNotFound');
        if (facility.status !== 'Active') throw conflict('FacilityInactive');
        const mod = await tx.selectFrom('modules').select(['active', 'service_id']).where('id', '=', cmd.moduleId).executeTakeFirst();
        if (!mod) throw notFound('ModuleNotFound');
        if (cmd.status === 'Enabled' && !mod.active) throw conflict('ModuleInactive');

        const before =
          (await tx
            .selectFrom('facility_modules')
            .select(['status', 'changed_at', 'changed_by', 'source_request_id'])
            .where('facility_id', '=', cmd.facilityId)
            .where('module_id', '=', cmd.moduleId)
            .forUpdate()
            .executeTakeFirst()) ?? null;
        if (before?.status === cmd.status) throw conflict('StatusUnchanged');

        const requestId = cmd.sourceRequestId ? await this.checkRequest(tx, cmd.sourceRequestId, cmd.facilityId, cmd.moduleId, cmd.status) : null;

        const values = { status: cmd.status, changed_at: sql<Date>`now()`, changed_by: actor.userId, source_request_id: requestId };
        const after = await tx
          .insertInto('facility_modules')
          .values({ facility_id: cmd.facilityId, module_id: cmd.moduleId, ...values })
          .onConflict((oc) => oc.columns(['facility_id', 'module_id']).doUpdateSet(values))
          .returning(['status', 'changed_at', 'changed_by', 'source_request_id'])
          .executeTakeFirstOrThrow();

        if (requestId) {
          const done = await tx
            .updateTable('module_change_requests')
            .set({ fulfilled_at: sql`now()`, fulfilled_by: actor.userId })
            .where('id', '=', requestId)
            .where('fulfilled_at', 'is', null)
            .returning('id')
            .executeTakeFirst();
          if (!done) throw conflict('RequestAlreadyFulfilled');
        }

        return {
          result: { facilityId: cmd.facilityId, moduleId: cmd.moduleId, status: after.status, fulfilledRequestId: requestId },
          audit: {
            target: { type: 'facility_module', id: cmd.moduleId, service_id: mod.service_id },
            facility_id: cmd.facilityId,
            session_id: actor.sessionId,
            request_id: requestId,
            before,
            after,
          },
        };
      },
    );
  }

  private async checkRequest(tx: Tx, id: string, facilityId: string, moduleId: string, status: string): Promise<string> {
    const req = await tx
      .selectFrom('module_change_requests')
      .select(['id', 'facility_id', 'module_id', 'status', 'approved_status', 'fulfilled_at'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst();
    if (!req) throw notFound('RequestNotFound');
    if (req.status !== 'Approved' && req.status !== 'ModifiedApproved') throw conflict('RequestNotApproved');
    if (req.fulfilled_at) throw conflict('RequestAlreadyFulfilled');
    if (req.facility_id !== facilityId || req.module_id !== moduleId) throw forbidden('RequestTargetMismatch');
    if (req.approved_status !== status) throw forbidden('RequestStatusMismatch');
    // TODO(open-question): may the approving Central Administrator also fulfil? Not restricted yet.
    return req.id;
  }
}
