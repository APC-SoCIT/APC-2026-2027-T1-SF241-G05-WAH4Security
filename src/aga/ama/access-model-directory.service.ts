import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { forbidden } from '../../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../../common/use-case/run-use-case';

export const listRolesSchema = z
  .object({
    /** Also say which roles / permissions this facility's administrator may grant (decision 14). */
    facilityId: uuid().optional(),
    includeInactive: z.boolean().default(false),
  })
  .strict();

export interface RoleView {
  id: string;
  code: string;
  name: string;
  description: string | null;
  /** Central = Super Admin, Facility = Facility Admin, Service = everyone else. */
  roleScope: string;
  active: boolean;
  permissionIds: string[];
  /** People holding it (live assignments) across the facilities the caller can see. */
  holderCount: number;
  /** Only with `facilityId`: on that facility's grantable list. */
  grantable: boolean | null;
}

export interface PermissionView {
  id: string;
  code: string;
  name: string;
  action: string;
  moduleId: string | null;
  moduleCode: string | null;
  active: boolean;
  grantable: boolean | null;
}

/**
 * The Roles page and the role pickers (supporting reads of UC-AGA-01 / UC-AGA-02 / UC-AGA-09,
 * decision G4): the global catalog of roles and permissions with role-permission mappings and
 * holder counts. Super Admin: everything, and any facility's grantable lists. Facility Admin:
 * only what their own facility may grant (for the onboarding and access dialogs).
 * Refusals are audited as UC-AGA-01.
 */
@Injectable()
export class AccessModelDirectoryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  listRolesAndPermissions(caller: UserCaller, input: unknown = {}): Promise<{ facilityId: string | null; roles: RoleView[]; permissions: PermissionView[] }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-AGA-01', action: 'ListRolesAndPermissions', actor: { type: 'User', id: caller.userId }, client: caller.client },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
        const q = parseInput(listRolesSchema, input);
        let facilityId = q.facilityId ?? null;
        const fa = kind === 'FacilityAdministrator';
        if (fa) {
          if (facilityId && facilityId !== actor.adminFacilityId) throw forbidden('WrongFacility');
          facilityId = actor.adminFacilityId;
        }
        const f = facilityId ?? '00000000-0000-0000-0000-000000000000';

        let roles = tx
          .selectFrom('roles as r')
          .select(['r.id', 'r.code', 'r.name', 'r.description', 'r.role_scope as roleScope', 'r.active'])
          .select([
            sql<string[]>`coalesce((SELECT array_agg(rp.permission_id ORDER BY rp.permission_id) FROM role_permissions rp WHERE rp.role_id = r.id), '{}')`.as('permissionIds'),
            sql<number>`(SELECT count(DISTINCT uf.user_id)::int FROM access_assignments a JOIN user_facilities uf ON uf.id = a.user_facility_id
                          WHERE a.role_id = r.id AND a.revoked_at IS NULL AND uf.status = 'Active' ${fa ? sql`AND uf.facility_id = ${f}` : sql``})`.as('holderCount'),
            sql<boolean>`EXISTS (SELECT 1 FROM facility_grantable_roles g WHERE g.role_id = r.id AND g.facility_id = ${f})`.as('grantable'),
          ])
          .orderBy('r.name');
        let permissions = tx
          .selectFrom('permissions as p')
          .leftJoin('modules as m', 'm.id', 'p.module_id')
          .select(['p.id', 'p.code', 'p.name', 'p.action', 'p.module_id as moduleId', 'm.code as moduleCode', 'p.active'])
          .select(sql<boolean>`EXISTS (SELECT 1 FROM facility_grantable_permissions g WHERE g.permission_id = p.id AND g.facility_id = ${f})`.as('grantable'))
          .orderBy('p.code');
        if (!q.includeInactive || fa) {
          roles = roles.where('r.active', '=', true);
          permissions = permissions.where('p.active', '=', true);
        }
        if (fa) {
          // Only what their facility may grant (and never an administrator role).
          roles = roles.where('r.role_scope', '=', 'Service').where('r.id', 'in', tx.selectFrom('facility_grantable_roles').select('role_id').where('facility_id', '=', f));
          permissions = permissions.where('p.id', 'in', tx.selectFrom('facility_grantable_permissions').select('permission_id').where('facility_id', '=', f));
        }
        const withFacility = facilityId !== null;
        return {
          readOnly: {
            facilityId,
            roles: (await roles.execute()).map((r) => ({ ...r, grantable: withFacility ? r.grantable : null })),
            permissions: (await permissions.execute()).map((p) => ({ ...p, grantable: withFacility ? p.grantable : null })),
          },
        };
      },
    );
  }
}
