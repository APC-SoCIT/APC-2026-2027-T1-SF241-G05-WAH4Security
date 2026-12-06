import type { Tx } from '../../common/database/database';
import { conflict, notFound } from '../../common/use-case/errors';

/** Every id must name an existing, active role / permission. */
export async function requireActive(tx: Tx, table: 'roles' | 'permissions', ids: string[], what: 'Role' | 'Permission') {
  if (!ids.length) return;
  const rows = await tx.selectFrom(table).select(['id', 'active']).where('id', 'in', ids).execute();
  if (rows.length !== new Set(ids).size) throw notFound(`${what}NotFound`);
  if (rows.some((r) => !r.active)) throw conflict(`${what}Inactive`);
}
