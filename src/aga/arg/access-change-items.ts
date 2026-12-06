import { z } from 'zod';
import type { Tx } from '../../common/database/database';
import { conflict, invalid, notFound } from '../../common/use-case/errors';
import { uuid } from '../../common/use-case/run-use-case';
import { requireActive } from './catalog-checks';

/** One requested change to a user's access at a facility (UC-AGA-05 / UC-AGA-06). */
export const accessChangeItem = z.discriminatedUnion('action', [
  z.object({ action: z.literal('AddRole'), roleId: uuid() }).strict(),
  z.object({ action: z.literal('RemoveRole'), roleId: uuid() }).strict(),
  z.object({ action: z.literal('GrantPermission'), permissionId: uuid() }).strict(),
  z.object({ action: z.literal('RevokePermission'), permissionId: uuid() }).strict(),
  z.object({ action: z.literal('RemoveOverride'), permissionId: uuid() }).strict(),
]);
export type AccessChangeItem = z.infer<typeof accessChangeItem>;

export const itemKey = (action: string, id: string | null) => `${action}:${id ?? ''}`;
export const keyOfItem = (i: AccessChangeItem) => itemKey(i.action, 'roleId' in i ? i.roleId : i.permissionId);

/** Row values for access_request_items. */
export function itemRow(i: AccessChangeItem) {
  return 'roleId' in i ? { action: i.action, role_id: i.roleId } : { action: i.action, permission_id: i.permissionId };
}

/**
 * Checks each item makes sense against the user's current access at the facility (an affiliation
 * id `ufId`): roles/permissions to add exist and are active; a role to add is not already held, a
 * role to remove is held; a Grant/Revoke has no live override yet; an override to remove exists.
 * `known` holds keys already present (duplicates are refused).
 */
export async function checkAccessChangeItems(tx: Tx, ufId: string, items: AccessChangeItem[], known = new Set<string>()): Promise<void> {
  for (const i of items) {
    const k = keyOfItem(i);
    if (known.has(k)) throw invalid('DuplicateItem', ['items']);
    known.add(k);
  }
  await requireActive(tx, 'roles', items.flatMap((i) => (i.action === 'AddRole' ? [i.roleId] : [])), 'Role');
  await requireActive(tx, 'permissions', items.flatMap((i) => (i.action === 'GrantPermission' || i.action === 'RevokePermission' ? [i.permissionId] : [])), 'Permission');

  const roles = new Set(
    (await tx.selectFrom('access_assignments').select('role_id').where('user_facility_id', '=', ufId).where('revoked_at', 'is', null).execute()).map((r) => r.role_id),
  );
  const overrides = new Set(
    (await tx.selectFrom('assignment_permission_overrides').select('permission_id').where('user_facility_id', '=', ufId).where('revoked_at', 'is', null).execute()).map(
      (r) => r.permission_id,
    ),
  );
  for (const i of items) {
    if (i.action === 'AddRole' && roles.has(i.roleId)) throw conflict('RoleAlreadyAssigned');
    if (i.action === 'RemoveRole' && !roles.has(i.roleId)) throw notFound('RoleNotAssigned');
    if ((i.action === 'GrantPermission' || i.action === 'RevokePermission') && overrides.has(i.permissionId)) throw conflict('OverrideAlreadyExists');
    if (i.action === 'RemoveOverride' && !overrides.has(i.permissionId)) throw notFound('OverrideNotFound');
  }
}
