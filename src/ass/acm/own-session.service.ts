import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import type { AccountStatus } from '../../common/database/db.types';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { runUseCase } from '../../common/use-case/run-use-case';

/** The portal's name for the caller's administrative role (client: "Super Admin", "Facility Admin"). */
export type PortalRole = 'Super Admin' | 'Facility Admin' | 'Personnel';

export interface WhoAmI {
  userId: string;
  email: string;
  displayName: string;
  lastName: string | null;
  firstName: string | null;
  middleName: string | null;
  status: AccountStatus;
  role: PortalRole;
  /** A Facility Admin's facility; null otherwise. */
  adminFacilityId: string | null;
  session: { id: string; serviceCode: string | null; idleExpiresAt: Date; absoluteExpiresAt: Date };
  /**
   * The caller's own access per facility: roles and effective permissions (role permissions plus
   * Grant overrides, minus Revoke overrides, only where the permission's module is Enabled).
   */
  facilities: {
    facilityId: string;
    facilityName: string;
    wahGroup: string | null;
    roles: { id: string; code: string; name: string }[];
    permissions: string[];
  }[];
}

/**
 * The signed-in person's own session, for the portal (frontend team's request, 7 Dec 2026):
 * who-am-I and sign-out. Part of UC-ASS-03 Authenticate User (its session lifecycle).
 */
@Injectable()
export class OwnSessionService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /** Who the caller is: person, portal role, facility, and their own roles and permissions. Read-only. */
  whoAmI(caller: UserCaller): Promise<WhoAmI> {
    return runUseCase<WhoAmI>(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-ASS-03', action: 'WhoAmI', actor: { type: 'User', id: caller.userId }, client: caller.client, target: { type: 'user', id: caller.userId } },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'ServiceUser');
        const u = await tx
          .selectFrom('users')
          .select(['id', 'email', 'display_name', 'last_name', 'first_name', 'middle_name', 'status'])
          .where('id', '=', actor.userId)
          .executeTakeFirstOrThrow();
        const s = await tx
          .selectFrom('user_sessions as s')
          .leftJoin('participating_services as p', 'p.id', 's.service_id')
          .select(['s.id', 'p.code', 's.idle_expires_at', 's.absolute_expires_at'])
          .where('s.id', '=', actor.sessionId)
          .executeTakeFirstOrThrow();
        const affiliations = await tx
          .selectFrom('user_facilities as uf')
          .innerJoin('facilities as f', 'f.id', 'uf.facility_id')
          .select(['uf.id', 'uf.facility_id', 'f.name', 'f.wah_group'])
          .where('uf.user_id', '=', actor.userId)
          .where('uf.status', '=', 'Active')
          .orderBy('f.name')
          .execute();
        const facilities: WhoAmI['facilities'] = [];
        for (const a of affiliations) {
          const roles = await tx
            .selectFrom('access_assignments as aa')
            .innerJoin('roles as r', 'r.id', 'aa.role_id')
            .select(['r.id', 'r.code', 'r.name'])
            .where('aa.user_facility_id', '=', a.id)
            .where('aa.revoked_at', 'is', null)
            .where('r.active', '=', true)
            .where((eb) => eb.or([eb('aa.valid_until', 'is', null), eb('aa.valid_until', '>', sql<Date>`now()`)]))
            .orderBy('r.name')
            .execute();
          const perms = await sql<{ code: string }>`
            WITH live_overrides AS (
              SELECT permission_id, override_type FROM assignment_permission_overrides
               WHERE user_facility_id = ${a.id} AND revoked_at IS NULL AND (valid_until IS NULL OR valid_until > now())
            ), granted AS (
              SELECT rp.permission_id FROM access_assignments aa
                JOIN roles r ON r.id = aa.role_id AND r.active
                JOIN role_permissions rp ON rp.role_id = aa.role_id
               WHERE aa.user_facility_id = ${a.id} AND aa.revoked_at IS NULL AND (aa.valid_until IS NULL OR aa.valid_until > now())
              UNION
              SELECT permission_id FROM live_overrides WHERE override_type = 'Grant'
            )
            SELECT p.code FROM granted g
              JOIN permissions p ON p.id = g.permission_id AND p.active
              LEFT JOIN facility_modules fm ON fm.module_id = p.module_id AND fm.facility_id = ${a.facility_id}
             WHERE g.permission_id NOT IN (SELECT permission_id FROM live_overrides WHERE override_type = 'Revoke')
               AND (p.module_id IS NULL OR fm.status = 'Enabled')
             ORDER BY p.code`.execute(tx);
          facilities.push({ facilityId: a.facility_id, facilityName: a.name, wahGroup: a.wah_group, roles, permissions: perms.rows.map((r) => r.code) });
        }
        return {
          readOnly: {
            userId: u.id,
            email: u.email,
            displayName: u.display_name,
            lastName: u.last_name,
            firstName: u.first_name,
            middleName: u.middle_name,
            status: u.status,
            role: actor.adminScope === 'Central' ? 'Super Admin' : actor.adminScope === 'Facility' ? 'Facility Admin' : 'Personnel',
            adminFacilityId: actor.adminFacilityId,
            session: { id: s.id, serviceCode: s.code, idleExpiresAt: s.idle_expires_at, absoluteExpiresAt: s.absolute_expires_at },
            facilities,
          },
        };
      },
    );
  }

  /** Sign out: ends the caller's own current session (only that one), audited. */
  signOut(caller: UserCaller): Promise<{ sessionId: string }> {
    return runUseCase<{ sessionId: string }>(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-ASS-03', action: 'SignOut', actor: { type: 'User', id: caller.userId }, client: caller.client, target: { type: 'session', id: caller.sessionId } },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'ServiceUser');
        const after = await tx
          .updateTable('user_sessions')
          .set({ revoked_at: sql`now()`, revoked_by: actor.userId, revoke_reason: 'SignedOut' })
          .where('id', '=', actor.sessionId)
          .where('revoked_at', 'is', null)
          .returning(['id', 'revoked_at'])
          .executeTakeFirstOrThrow();
        return { result: { sessionId: after.id }, audit: { target: { type: 'session', id: after.id }, session_id: after.id, after } };
      },
    );
  }
}
