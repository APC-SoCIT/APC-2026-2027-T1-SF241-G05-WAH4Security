import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, forbidden, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';

/** Statuses an administrator (or a request) can set. ConfigFailed is recorded only when a setup fails. */
export const availabilityStatus = z.enum(['Enabled', 'Disabled', 'Removed']);
export type SettableStatus = z.infer<typeof availabilityStatus>;

export const configureSchema = z
  .object({
    /** One facility, or every facility with `allFacilities: true` (frontend "for all facilities"). */
    facilityId: uuid().optional(),
    allFacilities: z.literal(true).optional(),
    moduleId: uuid(),
    status: availabilityStatus,
    /** Required to turn a module off (Disabled / Removed) directly; frontend asks for a reason. */
    reason: z.string().trim().min(1).max(1000).optional(),
    /** Fulfils an Approved / ModifiedApproved module change request (rule 2). One facility only. */
    sourceRequestId: uuid().optional(),
  })
  .strict()
  .refine((c) => (c.facilityId === undefined) !== (c.allFacilities === undefined), { message: 'FacilityIdOrAllFacilities', path: ['facilityId'] })
  .refine((c) => !(c.allFacilities && c.sourceRequestId), { message: 'RequestIsForOneFacility', path: ['sourceRequestId'] });

export interface ModuleAvailabilityConfigured {
  /** The facility, or null for an all-facilities change. */
  facilityId: string | null;
  moduleId: string;
  status: SettableStatus;
  /** Facilities whose availability actually changed. */
  changedFacilityIds: string[];
  fulfilledRequestId: string | null;
}

@Injectable()
export class ModuleAvailabilityService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-03 Configure Facility Module Availability. Actor: Super Admin (WAH Central Administrator).
   *
   * Sets one module's availability (Enabled / Disabled / Removed), independent of roles, either at
   * one facility or at every facility (`allFacilities`, frontend "Turn off" / "for all facilities"):
   *  - all facilities, Enabled: every Active facility where it is not Enabled yet;
   *  - all facilities, Disabled / Removed: every facility where it has a different status.
   * Every change is kept in `facility_module_history` by a database trigger. A permission tied to a
   * module is denied (UC-AGA-07) wherever that module is not Enabled, ConfigFailed included.
   *
   * ConfigFailed (frontend "Setup failed, so the module stays off") is never set here; enabling a
   * module whose setup failed is the frontend's "Retry setup" and is audited as such.
   * Turning a module off directly needs a reason. Only an active module can be Enabled, and only
   * at an Active facility.
   *
   * With `sourceRequestId` (one facility only): the module change request must be Approved or
   * ModifiedApproved, not yet fulfilled, for this facility and module, and `status` must equal its
   * approved status. It is marked fulfilled (fulfilled_at / fulfilled_by) once, in the same transaction.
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
        if (cmd.status !== 'Enabled' && !cmd.sourceRequestId && !cmd.reason) throw invalid('InvalidInput', ['reason']);
        const mod = await tx.selectFrom('modules').select(['active', 'service_id']).where('id', '=', cmd.moduleId).executeTakeFirst();
        if (!mod) throw notFound('ModuleNotFound');
        if (cmd.status === 'Enabled' && !mod.active) throw conflict('ModuleInactive');

        const targets = cmd.facilityId ? [cmd.facilityId] : await this.allTargets(tx, cmd.moduleId, cmd.status);
        if (cmd.facilityId) {
          const facility = await tx.selectFrom('facilities').select('status').where('id', '=', cmd.facilityId).executeTakeFirst();
          if (!facility) throw notFound('FacilityNotFound');
          if (facility.status !== 'Active') throw conflict('FacilityInactive');
        }
        if (!targets.length) throw conflict('StatusUnchanged');

        const before = await tx
          .selectFrom('facility_modules')
          .select(['facility_id', 'status', 'changed_at', 'changed_by', 'source_request_id'])
          .where('facility_id', 'in', targets)
          .where('module_id', '=', cmd.moduleId)
          .forUpdate()
          .execute();
        if (cmd.facilityId && before[0]?.status === cmd.status) throw conflict('StatusUnchanged');
        const requestId = cmd.sourceRequestId ? await this.checkRequest(tx, cmd.sourceRequestId, cmd.facilityId!, cmd.moduleId, cmd.status) : null;

        const values = { status: cmd.status, changed_at: sql<Date>`now()`, changed_by: actor.userId, source_request_id: requestId };
        const after = await tx
          .insertInto('facility_modules')
          .values(targets.map((facility_id) => ({ facility_id, module_id: cmd.moduleId, ...values })))
          .onConflict((oc) => oc.columns(['facility_id', 'module_id']).doUpdateSet(values))
          .returning(['facility_id', 'status', 'changed_at', 'changed_by', 'source_request_id'])
          .execute();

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

        const retried = before.filter((b) => b.status === 'ConfigFailed' && cmd.status === 'Enabled').map((b) => b.facility_id);
        const one = cmd.facilityId !== undefined;
        return {
          result: { facilityId: cmd.facilityId ?? null, moduleId: cmd.moduleId, status: cmd.status, changedFacilityIds: targets, fulfilledRequestId: requestId },
          audit: {
            target: { type: 'facility_module', id: cmd.moduleId, service_id: mod.service_id },
            facility_id: cmd.facilityId ?? null,
            session_id: actor.sessionId,
            request_id: requestId,
            before: one ? (before[0] ? stripFacility(before[0]) : null) : { facilities: before },
            after: {
              ...(one ? stripFacility(after[0]!) : { all_facilities: true, facilities: after }),
              reason: cmd.reason ?? null,
              ...(retried.length ? { retried_setup_at: retried } : {}),
            },
          },
        };
      },
    );
  }

  /** Facilities an all-facilities change applies to (see the method comment). */
  private async allTargets(tx: Tx, moduleId: string, status: SettableStatus): Promise<string[]> {
    if (status === 'Enabled') {
      const rows = await tx
        .selectFrom('facilities as f')
        .leftJoin('facility_modules as fm', (j) => j.onRef('fm.facility_id', '=', 'f.id').on('fm.module_id', '=', moduleId))
        .select('f.id')
        .where('f.status', '=', 'Active')
        .where((eb) => eb.or([eb('fm.status', 'is', null), eb('fm.status', '<>', 'Enabled')]))
        .orderBy('f.id')
        .execute();
      return rows.map((r) => r.id);
    }
    const rows = await tx
      .selectFrom('facility_modules')
      .select('facility_id')
      .where('module_id', '=', moduleId)
      .where('status', '<>', status)
      .orderBy('facility_id')
      .execute();
    return rows.map((r) => r.facility_id);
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

const stripFacility = <T extends { facility_id: string }>({ facility_id: _f, ...rest }: T) => rest;
