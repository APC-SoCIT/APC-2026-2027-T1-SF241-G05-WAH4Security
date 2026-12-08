import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../../common/use-case/run-use-case';

/** Lower-case dotted/underscored codes, e.g. `wah4c.nurse` or `patient_record.read`. */
const code = z.string().trim().regex(/^[a-z][a-z0-9_.:-]{1,63}$/);
const name = z.string().trim().min(1).max(200);
const description = z.string().trim().max(2000).nullable().optional();

export const commandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CreateRole'), code, name, description }).strict(),
  z
    .object({ type: z.literal('UpdateRole'), roleId: uuid(), name: name.optional(), description, active: z.boolean().optional() })
    .strict(),
  z
    .object({
      type: z.literal('CreatePermission'),
      code,
      name,
      action: z.string().trim().regex(/^[a-z][a-z0-9_.:-]{0,63}$/),
      moduleId: uuid().nullable().optional(),
    })
    .strict(),
  z.object({ type: z.literal('UpdatePermission'), permissionId: uuid(), name: name.optional(), active: z.boolean().optional() }).strict(),
  z.object({ type: z.literal('AddRolePermission'), roleId: uuid(), permissionId: uuid() }).strict(),
  z.object({ type: z.literal('RemoveRolePermission'), roleId: uuid(), permissionId: uuid() }).strict(),
  z.object({ type: z.literal('AddGrantableRole'), facilityId: uuid(), roleId: uuid() }).strict(),
  z.object({ type: z.literal('RemoveGrantableRole'), facilityId: uuid(), roleId: uuid() }).strict(),
  z.object({ type: z.literal('AddGrantablePermission'), facilityId: uuid(), permissionId: uuid() }).strict(),
  z.object({ type: z.literal('RemoveGrantablePermission'), facilityId: uuid(), permissionId: uuid() }).strict(),
]);
export type AccessModelCommand = z.infer<typeof commandSchema>;

export interface AccessModelChanged {
  type: AccessModelCommand['type'];
  /** The id of the role or permission created or changed (for mappings: the role/permission id). */
  id: string;
}

const auditTarget = (cmd: AccessModelCommand, id: string) => {
  switch (cmd.type) {
    case 'CreateRole':
    case 'UpdateRole':
      return { type: 'role', id };
    case 'CreatePermission':
    case 'UpdatePermission':
      return { type: 'permission', id };
    case 'AddRolePermission':
    case 'RemoveRolePermission':
      return { type: 'role_permission', id: cmd.roleId, permission_id: cmd.permissionId };
    case 'AddGrantableRole':
    case 'RemoveGrantableRole':
      return { type: 'facility_grantable_role', id: cmd.roleId, facility_id: cmd.facilityId };
    case 'AddGrantablePermission':
    case 'RemoveGrantablePermission':
      return { type: 'facility_grantable_permission', id: cmd.permissionId, facility_id: cmd.facilityId };
  }
};

@Injectable()
export class AccessModelService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-AGA-01 Configure Roles and Permissions. Actor: WAH Central Administrator only (rule 8: a
   * Facility Administrator can never create or edit roles or permissions).
   *
   * One command per call, so each change gets its own audit record with before/after:
   * create/update roles and permissions in the global catalog, map permissions to roles, and
   * (decision 14, interim placement) maintain each facility's grantable allowlist
   * (`facility_grantable_roles` / `facility_grantable_permissions`).
   *
   * Roles and permissions are never deleted: they are deactivated (`active = false`). Codes and a
   * permission's module are immutable once created. Only active roles/permissions can be mapped or
   * allowlisted, and a permission can only be tied to an active module.
   */
  configureRolesAndPermissions(caller: UserCaller, input: unknown): Promise<AccessModelChanged> {
    const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
    return runUseCase<AccessModelChanged>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-AGA-01',
        action: typeof raw.type === 'string' ? `ConfigureRolesAndPermissions.${raw.type}` : 'ConfigureRolesAndPermissions',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'access_model', id: null },
        facilityId: typeof raw.facilityId === 'string' ? raw.facilityId : null,
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(commandSchema, input);
        const me = actor.userId;
        const { id, before, after } = await this.apply(tx, cmd, me);
        return {
          result: { type: cmd.type, id },
          audit: {
            target: auditTarget(cmd, id),
            facility_id: 'facilityId' in cmd ? cmd.facilityId : null,
            session_id: actor.sessionId,
            before,
            after,
          },
        };
      },
    );
  }

  private async apply(tx: Tx, cmd: AccessModelCommand, me: string): Promise<{ id: string; before: unknown; after: unknown }> {
    switch (cmd.type) {
      case 'CreateRole': {
        if (await tx.selectFrom('roles').select('id').where('code', '=', cmd.code).executeTakeFirst()) throw conflict('RoleCodeTaken');
        const after = await tx
          .insertInto('roles')
          .values({ code: cmd.code, name: cmd.name, description: cmd.description ?? null, created_by: me, updated_by: me })
          .returning(['id', 'code', 'name', 'description', 'active'])
          .executeTakeFirstOrThrow();
        return { id: after.id, before: null, after };
      }
      case 'UpdateRole': {
        const changes = {
          ...(cmd.name !== undefined ? { name: cmd.name } : {}),
          ...(cmd.description !== undefined ? { description: cmd.description } : {}),
          ...(cmd.active !== undefined ? { active: cmd.active } : {}),
        };
        if (!Object.keys(changes).length) throw invalid('NothingToChange');
        const before = await tx
          .selectFrom('roles')
          .select(['id', 'code', 'name', 'description', 'active'])
          .where('id', '=', cmd.roleId)
          .forUpdate()
          .executeTakeFirst();
        if (!before) throw notFound('RoleNotFound');
        const after = await tx
          .updateTable('roles')
          .set({ ...changes, updated_by: me, updated_at: sql`now()` })
          .where('id', '=', cmd.roleId)
          .returning(['id', 'code', 'name', 'description', 'active'])
          .executeTakeFirstOrThrow();
        return { id: after.id, before, after };
      }
      case 'CreatePermission': {
        if (await tx.selectFrom('permissions').select('id').where('code', '=', cmd.code).executeTakeFirst()) {
          throw conflict('PermissionCodeTaken');
        }
        if (cmd.moduleId) {
          const mod = await tx.selectFrom('modules').select('active').where('id', '=', cmd.moduleId).executeTakeFirst();
          if (!mod) throw notFound('ModuleNotFound');
          if (!mod.active) throw conflict('ModuleInactive');
        }
        const after = await tx
          .insertInto('permissions')
          .values({ code: cmd.code, name: cmd.name, action: cmd.action, module_id: cmd.moduleId ?? null, created_by: me, updated_by: me })
          .returning(['id', 'code', 'name', 'action', 'module_id', 'active'])
          .executeTakeFirstOrThrow();
        return { id: after.id, before: null, after };
      }
      case 'UpdatePermission': {
        const changes = {
          ...(cmd.name !== undefined ? { name: cmd.name } : {}),
          ...(cmd.active !== undefined ? { active: cmd.active } : {}),
        };
        if (!Object.keys(changes).length) throw invalid('NothingToChange');
        const before = await tx
          .selectFrom('permissions')
          .select(['id', 'code', 'name', 'action', 'module_id', 'active'])
          .where('id', '=', cmd.permissionId)
          .forUpdate()
          .executeTakeFirst();
        if (!before) throw notFound('PermissionNotFound');
        const after = await tx
          .updateTable('permissions')
          .set({ ...changes, updated_by: me, updated_at: sql`now()` })
          .where('id', '=', cmd.permissionId)
          .returning(['id', 'code', 'name', 'action', 'module_id', 'active'])
          .executeTakeFirstOrThrow();
        return { id: after.id, before, after };
      }
      case 'AddRolePermission': {
        await this.activeRole(tx, cmd.roleId);
        await this.activePermission(tx, cmd.permissionId);
        const row = await tx
          .insertInto('role_permissions')
          .values({ role_id: cmd.roleId, permission_id: cmd.permissionId, added_by: me })
          .onConflict((oc) => oc.columns(['role_id', 'permission_id']).doNothing())
          .returning(['role_id', 'permission_id'])
          .executeTakeFirst();
        if (!row) throw conflict('AlreadyMapped');
        return { id: cmd.roleId, before: null, after: row };
      }
      case 'RemoveRolePermission': {
        const before = await tx
          .deleteFrom('role_permissions')
          .where('role_id', '=', cmd.roleId)
          .where('permission_id', '=', cmd.permissionId)
          .returningAll()
          .executeTakeFirst();
        if (!before) throw notFound('MappingNotFound');
        return { id: cmd.roleId, before, after: null };
      }
      case 'AddGrantableRole': {
        await this.facility(tx, cmd.facilityId);
        await this.activeRole(tx, cmd.roleId);
        const row = await tx
          .insertInto('facility_grantable_roles')
          .values({ facility_id: cmd.facilityId, role_id: cmd.roleId, added_by: me })
          .onConflict((oc) => oc.columns(['facility_id', 'role_id']).doNothing())
          .returning(['facility_id', 'role_id'])
          .executeTakeFirst();
        if (!row) throw conflict('AlreadyGrantable');
        return { id: cmd.roleId, before: null, after: row };
      }
      case 'RemoveGrantableRole': {
        const before = await tx
          .deleteFrom('facility_grantable_roles')
          .where('facility_id', '=', cmd.facilityId)
          .where('role_id', '=', cmd.roleId)
          .returningAll()
          .executeTakeFirst();
        if (!before) throw notFound('NotGrantable');
        return { id: cmd.roleId, before, after: null };
      }
      case 'AddGrantablePermission': {
        await this.facility(tx, cmd.facilityId);
        await this.activePermission(tx, cmd.permissionId);
        const row = await tx
          .insertInto('facility_grantable_permissions')
          .values({ facility_id: cmd.facilityId, permission_id: cmd.permissionId, added_by: me })
          .onConflict((oc) => oc.columns(['facility_id', 'permission_id']).doNothing())
          .returning(['facility_id', 'permission_id'])
          .executeTakeFirst();
        if (!row) throw conflict('AlreadyGrantable');
        return { id: cmd.permissionId, before: null, after: row };
      }
      case 'RemoveGrantablePermission': {
        const before = await tx
          .deleteFrom('facility_grantable_permissions')
          .where('facility_id', '=', cmd.facilityId)
          .where('permission_id', '=', cmd.permissionId)
          .returningAll()
          .executeTakeFirst();
        if (!before) throw notFound('NotGrantable');
        return { id: cmd.permissionId, before, after: null };
      }
    }
  }

  private async activeRole(tx: Tx, id: string) {
    const r = await tx.selectFrom('roles').select('active').where('id', '=', id).executeTakeFirst();
    if (!r) throw notFound('RoleNotFound');
    if (!r.active) throw conflict('RoleInactive');
  }

  private async activePermission(tx: Tx, id: string) {
    const p = await tx.selectFrom('permissions').select('active').where('id', '=', id).executeTakeFirst();
    if (!p) throw notFound('PermissionNotFound');
    if (!p.active) throw conflict('PermissionInactive');
  }

  private async facility(tx: Tx, id: string) {
    if (!(await tx.selectFrom('facilities').select('id').where('id', '=', id).executeTakeFirst())) throw notFound('FacilityNotFound');
  }
}
