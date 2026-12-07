import type { AuditSeverity } from './audit-severity';

/**
 * One audit document. Field names follow the audit store's JSON schema in the SRS (section 2.x):
 * occurred_at, use_case_code, action, outcome, actor, target, facility_id, session_id, request_id,
 * before, after, plus the client IP / User-Agent forwarded by the reverse proxy.
 *
 * Never put a password, raw session token, OTP or any hash of them in a record (rule 3).
 */
export type AuditOutcome = 'Success' | 'Denied' | 'Failure';

export interface AuditActor {
  type: 'User' | 'Service' | 'System';
  /** users.id or participating_services.id; null when the caller is not (yet) identified. */
  id: string | null;
  /** For a Service actor: its code (WAH4C, WAH4H, WAH4PCE), when known. */
  code?: string | null;
}

export interface AuditRecord {
  occurred_at: Date;
  /** e.g. 'UC-ASS-03'. Null only for ops scripts, which have no use case (C5, C7). */
  use_case_code: string | null;
  action: string;
  outcome: AuditOutcome;
  actor: AuditActor;
  target: { type: string; id: string | null; [k: string]: unknown } | null;
  facility_id: string | null;
  session_id: string | null;
  request_id: string | null;
  before: unknown;
  after: unknown;
  /** Why a Denied/Failure happened, as a fixed code (never free text from the request). */
  reason?: string;
  client?: { ip: string | null; user_agent: string | null };
  /** Portal severity (auditSeverity); filled in by AuditService. */
  severity?: AuditSeverity;
  /** WAH group (WAH4C / WAH4H) of `facility_id`, for the portal's group view; filled in by AuditService. */
  wah_group?: string | null;
}
