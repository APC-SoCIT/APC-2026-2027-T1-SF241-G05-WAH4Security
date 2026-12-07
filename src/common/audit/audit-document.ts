import type { AuditOutcome, AuditRecord } from './audit-record';
import { AUDIT_SEVERITIES, type AuditSeverity, auditSeverity } from './audit-severity';

/**
 * The MongoDB audit document (collection `audit_logs`, database `wahrden_audit` by default).
 *
 * Field names follow the team's audit store definition (database/mongodb/WAHrden_Audit_MongoDB_v10.4.js
 * in the WAH4Security repository), with these deliberate differences:
 *  - ids are strings (PostgreSQL uuids here), not MySQL integers (CLAUDE.md: ignore MySQL);
 *  - `_id` is a string, so a record relayed from the outbox can never be inserted twice;
 *  - use-case codes are not limited to 01..07, and ops scripts write `use_case_code: null`;
 *  - a User actor may be unidentified (a failed sign-in for an unknown email must still be audited);
 *  - extra fields: reason_code, session_id, request_id, affected_resource_details, client, source;
 *  - portal fields (WAH4Security admin console audit log): severity and wah_group (the facility's
 *    WAH group, for the group view). Both are optional so documents written before them stay valid.
 * Never store a password, raw token, OTP or any hash of them (rule 3); AuditRecord already excludes them.
 */
export interface AuditDocument {
  _id: string;
  actor_type: 'User' | 'External_Service' | 'System';
  actor_user_id: string | null;
  external_service_actor: string | null;
  use_case_code: string | null;
  action_type: string;
  affected_resource_type: string;
  affected_resource_id: string | null;
  affected_resource_details: Record<string, unknown> | null;
  facility_id: string | null;
  outcome: AuditOutcome;
  /** The fixed reason code of a Denied/Failure record (never free text from a request). */
  reason_code: string | null;
  reason_or_context: string | null;
  previous_state_json: Record<string, unknown> | null;
  resulting_state_json: Record<string, unknown> | null;
  session_id: string | null;
  request_id: string | null;
  client: { ip: string | null; user_agent: string | null } | null;
  /** Portal severity (critical, high, medium, low, info). */
  severity?: AuditSeverity;
  /** WAH group (WAH4C / WAH4H) of the record's facility, or null. */
  wah_group?: string | null;
  /** `outbox`: a Success record relayed from PostgreSQL; `direct`: written straight to MongoDB. */
  source: 'outbox' | 'direct';
  created_at: Date;
}

export const AUDIT_COLLECTION = 'audit_logs';

/** Service code used when a caller presented service credentials that matched no service. */
export const UNIDENTIFIED_SERVICE = 'UNIDENTIFIED';

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const asObject = (v: unknown): Record<string, unknown> | null =>
  v === null || v === undefined ? null : typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v };

/** Maps an audit record to its MongoDB document. */
export function toAuditDocument(r: AuditRecord, meta: { id: string; source: 'outbox' | 'direct'; createdAt?: Date }): AuditDocument {
  const actorType = r.actor.type === 'Service' ? 'External_Service' : r.actor.type;
  const { type: targetType, id: targetId, ...details } = r.target ?? { type: 'none', id: null };
  return {
    _id: meta.id,
    actor_type: actorType,
    actor_user_id: r.actor.type === 'User' ? str(r.actor.id) : null,
    external_service_actor: r.actor.type === 'Service' ? (str(r.actor.code) ?? UNIDENTIFIED_SERVICE) : null,
    use_case_code: r.use_case_code,
    action_type: r.action,
    affected_resource_type: str(targetType) ?? 'none',
    affected_resource_id: str(targetId),
    affected_resource_details: Object.keys(details).length ? details : null,
    facility_id: str(r.facility_id),
    outcome: r.outcome,
    reason_code: str(r.reason),
    reason_or_context: str(r.reason),
    previous_state_json: asObject(r.before),
    resulting_state_json: asObject(r.after),
    session_id: str(r.session_id),
    request_id: str(r.request_id),
    client: r.client ? { ip: r.client.ip, user_agent: r.client.user_agent } : null,
    severity: r.severity ?? auditSeverity(r),
    wah_group: r.wah_group ?? null,
    source: meta.source,
    created_at: meta.createdAt ?? new Date(r.occurred_at),
  };
}

/** Maps a stored document back to the record shape the OSO use cases return. */
export function fromAuditDocument(d: AuditDocument): AuditRecord & { record_id: string } {
  const actorType = d.actor_type === 'External_Service' ? 'Service' : d.actor_type;
  return {
    record_id: d._id,
    occurred_at: d.created_at,
    use_case_code: d.use_case_code,
    action: d.action_type,
    outcome: d.outcome,
    actor: {
      type: actorType,
      id: d.actor_user_id,
      ...(d.external_service_actor ? { code: d.external_service_actor } : {}),
    },
    target: { type: d.affected_resource_type, id: d.affected_resource_id, ...(d.affected_resource_details ?? {}) },
    facility_id: d.facility_id,
    session_id: d.session_id,
    request_id: d.request_id,
    before: d.previous_state_json,
    after: d.resulting_state_json,
    ...(d.reason_code ? { reason: d.reason_code } : {}),
    ...(d.client ? { client: d.client } : {}),
    severity: d.severity ?? auditSeverity({ use_case_code: d.use_case_code, outcome: d.outcome, reason: d.reason_code ?? undefined, after: d.resulting_state_json }),
    wah_group: d.wah_group ?? null,
  };
}

const nullable = (bsonType: string) => ({ bsonType: [bsonType, 'null'] });

/**
 * Server-side validation for `audit_logs` (validationLevel strict, validationAction error), adapted
 * from the team's v10.4 definition as described on AuditDocument.
 */
export const AUDIT_VALIDATOR = {
  $and: [
    {
      $jsonSchema: {
        bsonType: 'object',
        required: ['_id', 'actor_type', 'action_type', 'affected_resource_type', 'outcome', 'source', 'created_at'],
        additionalProperties: false,
        properties: {
          _id: { bsonType: 'string', minLength: 1 },
          actor_type: { bsonType: 'string', enum: ['User', 'External_Service', 'System'] },
          actor_user_id: nullable('string'),
          external_service_actor: { bsonType: ['string', 'null'], pattern: '^[A-Z0-9]{2,32}$' },
          use_case_code: { bsonType: ['string', 'null'], pattern: '^UC-(IAL|ASS|AGA|FMG|OSO)-[0-9]{2}$' },
          action_type: { bsonType: 'string', minLength: 1 },
          affected_resource_type: { bsonType: 'string', minLength: 1 },
          affected_resource_id: nullable('string'),
          affected_resource_details: nullable('object'),
          facility_id: nullable('string'),
          outcome: { bsonType: 'string', enum: ['Success', 'Denied', 'Failure'] },
          reason_code: nullable('string'),
          reason_or_context: { bsonType: ['string', 'null'], minLength: 1 },
          previous_state_json: nullable('object'),
          resulting_state_json: nullable('object'),
          session_id: nullable('string'),
          request_id: nullable('string'),
          client: nullable('object'),
          severity: { bsonType: 'string', enum: [...AUDIT_SEVERITIES] },
          wah_group: { bsonType: ['string', 'null'], enum: ['WAH4C', 'WAH4H', null] },
          source: { bsonType: 'string', enum: ['outbox', 'direct'] },
          created_at: { bsonType: 'date' },
        },
      },
    },
    {
      $or: [
        { actor_type: 'User', external_service_actor: null },
        { actor_type: 'External_Service', external_service_actor: { $ne: null } },
        { actor_type: 'System', actor_user_id: null, external_service_actor: null },
      ],
    },
  ],
};

/** The team's five indexes (the outbox relay's idempotency relies on _id, unique already), plus two for the portal's filters. */
export const AUDIT_INDEXES: { key: Record<string, 1 | -1>; name: string }[] = [
  { key: { created_at: -1 }, name: 'idx_audit_created' },
  { key: { use_case_code: 1, outcome: 1 }, name: 'idx_audit_usecase_outcome' },
  { key: { affected_resource_type: 1, affected_resource_id: 1 }, name: 'idx_audit_resource' },
  { key: { actor_user_id: 1, created_at: -1 }, name: 'idx_audit_actor_user' },
  { key: { facility_id: 1, created_at: -1 }, name: 'idx_audit_facility' },
  // Portal audit log filters (severity, WAH group).
  { key: { severity: 1, created_at: -1 }, name: 'idx_audit_severity' },
  { key: { wah_group: 1, created_at: -1 }, name: 'idx_audit_group' },
];
