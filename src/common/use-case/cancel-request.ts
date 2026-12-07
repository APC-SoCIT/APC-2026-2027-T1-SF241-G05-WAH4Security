import { sql } from 'kysely';
import type { Tx } from '../database/database';
import { conflict, notFound } from './errors';

/**
 * Cancels a Pending governance request (frontend "Cancel the request"). Only the person who
 * submitted it, and only while it is Pending: the conditional update makes a concurrent review
 * win cleanly (Conflict RequestNoLongerPending). Requests are never deleted; Cancelled is a
 * final state with cancelled_at / cancelled_by.
 */
export async function cancelPendingRequest(
  tx: Tx,
  table: 'access_requests' | 'module_change_requests',
  requestId: string,
  actorUserId: string,
  check?: (row: { facility_id: string; request_type?: string }) => void,
) {
  const row = await tx
    .selectFrom(table)
    .selectAll()
    .where('id', '=', requestId)
    .forUpdate()
    .executeTakeFirst();
  if (!row) throw notFound('RequestNotFound');
  // Someone else's request looks the same as a missing one.
  if (row.requested_by !== actorUserId) throw notFound('RequestNotFound');
  check?.(row as { facility_id: string; request_type?: string });
  if (row.status !== 'Pending') throw conflict('RequestNoLongerPending');
  const after = await tx
    .updateTable(table)
    .set({ status: 'Cancelled', cancelled_at: sql`now()`, cancelled_by: actorUserId })
    .where('id', '=', requestId)
    .where('status', '=', 'Pending')
    .returning(['id', 'status', 'cancelled_at'])
    .executeTakeFirst();
  if (!after) throw conflict('RequestNoLongerPending');
  return { before: { status: row.status }, after, facilityId: row.facility_id };
}
