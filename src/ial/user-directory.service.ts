import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database } from '../common/database/database';
import type { AccountStatus } from '../common/database/db.types';
import { visibleFacilityIds } from '../common/scope/group-facilities';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { forbidden } from '../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../common/use-case/run-use-case';

export const listSchema = z
  .object({
    status: z.enum(['PendingActivation', 'Active', 'Inactive', 'Deactivated']).optional(),
    facilityId: uuid().optional(),
    roleId: uuid().optional(),
    /** Part of a name or email, case ignored. */
    search: z.string().trim().min(1).max(100).optional(),
    limit: z.number().int().min(1).max(200).default(25),
    offset: z.number().int().min(0).max(100_000).default(0),
  })
  .strict();

export interface UserListEntry {
  id: string;
  email: string;
  displayName: string;
  lastName: string | null;
  firstName: string | null;
  middleName: string | null;
  status: AccountStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
  /** Latest activation link result, for Pending Activation accounts. */
  activationEmail: 'Sent' | 'Failed' | null;
  /** Live access, limited to the facilities the caller may see. */
  facilities: { facilityId: string; facilityName: string; roleIds: string[] }[];
}

export interface UserList {
  total: number;
  limit: number;
  offset: number;
  users: UserListEntry[];
}

/**
 * The people list behind the portal's Users page (frontend "Identity governance"): filter by
 * status, facility, role and text, with paging. Supporting read for UC-IAL-02 and UC-AGA-02 (G4).
 * Super Admin: everyone. Facility Admin: people with live access at a facility of their own WAH
 * group (frontend: group-wide visibility); only those facilities' access is shown.
 * Successful reads write no audit record; refusals are audited.
 */
@Injectable()
export class UserDirectoryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  listUsers(caller: UserCaller, input: unknown = {}): Promise<UserList> {
    return runUseCase<UserList>(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-IAL-02', action: 'ListUsers', actor: { type: 'User', id: caller.userId }, client: caller.client, target: { type: 'user', id: null } },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
        const q = parseInput(listSchema, input);
        const visible = kind === 'FacilityAdministrator' ? await visibleFacilityIds(tx, actor.adminFacilityId!) : null;
        if (visible && q.facilityId && !visible.includes(q.facilityId)) throw forbidden('FacilityNotVisible');

        let base = tx.selectFrom('users as u');
        if (q.status) base = base.where('u.status', '=', q.status);
        if (q.search) {
          const like = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          base = base.where((eb) => eb.or([eb('u.email', 'ilike', like), eb('u.display_name', 'ilike', like)]));
        }
        const facilityFilter = q.facilityId ? [q.facilityId] : visible;
        if (facilityFilter || q.roleId) {
          base = base.where(({ exists, selectFrom }) => {
            let sub = selectFrom('user_facilities as uf').select(sql`1`.as('x')).whereRef('uf.user_id', '=', 'u.id').where('uf.status', '=', 'Active');
            if (facilityFilter) sub = sub.where('uf.facility_id', 'in', facilityFilter);
            if (q.roleId) {
              sub = sub.where(({ exists: ex, selectFrom: sf }) =>
                ex(sf('access_assignments as aa').select(sql`1`.as('y')).whereRef('aa.user_facility_id', '=', 'uf.id').where('aa.role_id', '=', q.roleId!).where('aa.revoked_at', 'is', null)),
              );
            }
            return exists(sub);
          });
        }

        const { total } = await base.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow();
        const page = await base
          .select([
            'u.id', 'u.email', 'u.display_name', 'u.last_name', 'u.first_name', 'u.middle_name', 'u.status', 'u.last_login_at', 'u.created_at',
            (eb) =>
              eb
                .selectFrom('account_activation_links as l')
                .select('l.email_result')
                .whereRef('l.user_id', '=', 'u.id')
                .orderBy('l.created_at', 'desc')
                .limit(1)
                .as('activation_email'),
          ])
          .orderBy('u.display_name')
          .orderBy('u.id')
          .limit(q.limit)
          .offset(q.offset)
          .execute();

        const ids = page.map((p) => p.id);
        let access = ids.length
          ? tx
              .selectFrom('user_facilities as uf')
              .innerJoin('facilities as f', 'f.id', 'uf.facility_id')
              .leftJoin('access_assignments as aa', (j) => j.onRef('aa.user_facility_id', '=', 'uf.id').on('aa.revoked_at', 'is', null))
              .select(['uf.user_id', 'uf.facility_id', 'f.name', 'aa.role_id'])
              .where('uf.user_id', 'in', ids)
              .where('uf.status', '=', 'Active')
          : null;
        if (access && visible) access = access.where('uf.facility_id', 'in', visible);
        const rows = access ? await access.execute() : [];

        return {
          readOnly: {
            total,
            limit: q.limit,
            offset: q.offset,
            users: page.map((u) => {
              const mine = rows.filter((r) => r.user_id === u.id);
              const byFacility = new Map<string, UserListEntry['facilities'][number]>();
              for (const r of mine) {
                const f = byFacility.get(r.facility_id) ?? { facilityId: r.facility_id, facilityName: r.name, roleIds: [] };
                if (r.role_id) f.roleIds.push(r.role_id);
                byFacility.set(r.facility_id, f);
              }
              return {
                id: u.id,
                email: u.email,
                displayName: u.display_name,
                lastName: u.last_name,
                firstName: u.first_name,
                middleName: u.middle_name,
                status: u.status,
                lastLoginAt: u.last_login_at,
                createdAt: u.created_at,
                activationEmail: u.status === 'PendingActivation' ? (u.activation_email ?? null) : null,
                facilities: [...byFacility.values()],
              };
            }),
          },
        };
      },
    );
  }
}
