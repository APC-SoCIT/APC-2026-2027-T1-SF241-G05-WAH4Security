import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { forbidden, notFound } from '../../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../../common/use-case/run-use-case';

export const listModulesSchema = z.object({ facilityId: uuid().optional() }).strict();

export interface ModuleView {
  id: string;
  code: string;
  name: string;
  serviceCode: string;
  active: boolean;
  /** How many facilities have it in each state (Super Admin only; null for a Facility Admin). */
  facilityCounts: { Enabled: number; Disabled: number; Removed: number; ConfigFailed: number } | null;
  /** Its state at the requested facility (null when never set there, or no facility asked). */
  statusAtFacility: string | null;
  /** A Pending module change request for it at that facility, if any. */
  pendingRequestId: string | null;
}

/**
 * The Modules page (supporting read of UC-FMG-03 / UC-FMG-04, decision G4). Super Admin: every
 * module with counts per state, and the states at one facility when `facilityId` is given.
 * Facility Admin: the states at their own facility only (to request changes). Refusals are
 * audited as UC-FMG-03.
 */
@Injectable()
export class ModuleCatalogService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  listModules(caller: UserCaller, input: unknown = {}): Promise<{ facilityId: string | null; modules: ModuleView[] }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-FMG-03', action: 'ListModules', actor: { type: 'User', id: caller.userId }, client: caller.client },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
        const q = parseInput(listModulesSchema, input);
        let facilityId = q.facilityId ?? null;
        if (kind === 'FacilityAdministrator') {
          if (facilityId && facilityId !== actor.adminFacilityId) throw forbidden('WrongFacility');
          facilityId = actor.adminFacilityId;
        } else if (facilityId && !(await tx.selectFrom('facilities').select('id').where('id', '=', facilityId).executeTakeFirst())) {
          throw notFound('FacilityNotFound');
        }
        const rows = await tx
          .selectFrom('modules as m')
          .innerJoin('participating_services as s', 's.id', 'm.service_id')
          .leftJoin('facility_modules as here', (j) => j.onRef('here.module_id', '=', 'm.id').on('here.facility_id', '=', facilityId ?? '00000000-0000-0000-0000-000000000000'))
          .select(['m.id', 'm.code', 'm.name', 's.code as serviceCode', 'm.active', 'here.status as statusAtFacility'])
          .select([
            sql<number>`(SELECT count(*)::int FROM facility_modules x WHERE x.module_id = m.id AND x.status = 'Enabled')`.as('enabled'),
            sql<number>`(SELECT count(*)::int FROM facility_modules x WHERE x.module_id = m.id AND x.status = 'Disabled')`.as('disabled'),
            sql<number>`(SELECT count(*)::int FROM facility_modules x WHERE x.module_id = m.id AND x.status = 'Removed')`.as('removed'),
            sql<number>`(SELECT count(*)::int FROM facility_modules x WHERE x.module_id = m.id AND x.status = 'ConfigFailed')`.as('config_failed'),
            sql<string | null>`(SELECT r.id FROM module_change_requests r WHERE r.module_id = m.id AND r.facility_id = ${facilityId} AND r.status = 'Pending' LIMIT 1)`.as('pending'),
          ])
          .orderBy('s.code')
          .orderBy('m.name')
          .execute();
        const central = kind === 'CentralAdministrator';
        return {
          readOnly: {
            facilityId,
            modules: rows.map((r) => ({
              id: r.id,
              code: r.code,
              name: r.name,
              serviceCode: r.serviceCode,
              active: r.active,
              facilityCounts: central ? { Enabled: r.enabled, Disabled: r.disabled, Removed: r.removed, ConfigFailed: r.config_failed } : null,
              statusAtFacility: r.statusAtFacility ?? null,
              pendingRequestId: facilityId ? r.pending : null,
            })),
          },
        };
      },
    );
  }
}
