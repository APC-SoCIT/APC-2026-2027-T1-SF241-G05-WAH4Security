import type { Tx } from '../database/database';

/**
 * Facilities a Facility Admin may SEE (frontend lib/access.ts: "their own group's people,
 * facilities, sessions"): every facility in the same WAH group (WAH4C / WAH4H) as their own.
 * A facility with no group recorded yet sees only itself. Changing anything stays limited to
 * their own facility; the audit log is limited to their own facility (client answer, 7 Dec 2026).
 */
export async function visibleFacilityIds(tx: Tx, ownFacilityId: string): Promise<string[]> {
  const own = await tx.selectFrom('facilities').select('wah_group').where('id', '=', ownFacilityId).executeTakeFirst();
  if (!own?.wah_group) return [ownFacilityId];
  const rows = await tx.selectFrom('facilities').select('id').where('wah_group', '=', own.wah_group).execute();
  return rows.map((r) => r.id);
}
