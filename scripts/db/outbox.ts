import type { ClientBase } from 'pg';

/**
 * Writes a Success audit record to the transactional outbox (migration 7), in the caller's
 * transaction. Ops scripts have no use case (C5, C7), so they record their script name instead
 * and act as the System actor.
 */
export async function auditOpsChange(
  db: ClientBase,
  e: { script: string; action: string; aggregateType: string; aggregateId: string; before: unknown; after: unknown },
): Promise<void> {
  const payload = {
    useCase: null,
    source: `ops:${e.script}`,
    action: e.action,
    outcome: 'Success',
    actor: { type: 'System' },
    target: { type: e.aggregateType, id: e.aggregateId },
    facilityId: null,
    before: e.before,
    after: e.after,
  };
  await db.query(
    `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, actor_user_id, payload)
     VALUES ($1, $2, $3, NULL, $4)`,
    [e.aggregateType, e.aggregateId, e.action, JSON.stringify(payload)],
  );
}
