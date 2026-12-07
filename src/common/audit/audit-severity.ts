import type { AuditRecord } from './audit-record';

/** The portal's audit severities (frontend AuditSeverity), most serious first. */
export const AUDIT_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type AuditSeverity = (typeof AUDIT_SEVERITIES)[number];

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Severity of one audit record, as the portal's audit log shows it (frontend data.ts / store.tsx
 * examples). Computed from the record only, so the same record always gets the same severity.
 * TODO(audit-severity): INTERIM mapping; the client has not given a severity policy.
 *  - critical: a sign-in refused because the account is (or just got) locked; an account deactivated;
 *  - high: any Failure; role / permission configuration (UC-AGA-01), access changes (UC-AGA-02),
 *    ending someone's session (UC-ASS-04);
 *  - medium: any other Denied (except authorization decisions); module availability (UC-FMG-03);
 *    reports (UC-OSO-02); an activation email that could not be sent;
 *  - low: account recovery (UC-ASS-02); Denied authorization decisions (UC-AGA-07), which are routine;
 *  - info: everything else.
 */
export function auditSeverity(r: Pick<AuditRecord, 'use_case_code' | 'outcome' | 'reason' | 'after'>): AuditSeverity {
  const uc = r.use_case_code;
  if (r.outcome === 'Failure') return 'high';
  if (r.outcome === 'Denied') {
    if (uc === 'UC-ASS-03' && /Lock/.test(r.reason ?? '')) return 'critical';
    if (uc === 'UC-AGA-07') return 'low';
    return 'medium';
  }
  const after = obj(r.after);
  if (uc === 'UC-IAL-02' && after.status === 'Deactivated') return 'critical';
  if (uc === 'UC-AGA-01' || uc === 'UC-AGA-02' || uc === 'UC-ASS-04') return 'high';
  if (uc === 'UC-FMG-03' || uc === 'UC-OSO-02') return 'medium';
  const failedEmail =
    after.activation_email === 'Failed' || after.email_result === 'Failed' || obj(after.activation_link).email_result === 'Failed' || (typeof after.failed_activation_emails === 'number' && after.failed_activation_emails > 0);
  if (failedEmail) return 'medium';
  if (uc === 'UC-ASS-02') return 'low';
  return 'info';
}
