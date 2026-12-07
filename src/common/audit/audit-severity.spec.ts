import { auditSeverity } from './audit-severity';

const rec = (use_case_code: string | null, outcome: 'Success' | 'Denied' | 'Failure', extra: { reason?: string; after?: unknown } = {}) => ({
  use_case_code,
  outcome,
  reason: extra.reason,
  after: extra.after ?? null,
});

describe('auditSeverity (portal audit log)', () => {
  it('rates lockouts and deactivations critical', () => {
    expect(auditSeverity(rec('UC-ASS-03', 'Denied', { reason: 'AccountLocked' }))).toBe('critical');
    expect(auditSeverity(rec('UC-ASS-03', 'Denied', { reason: 'WrongPasswordLockedOut' }))).toBe('critical');
    expect(auditSeverity(rec('UC-IAL-02', 'Success', { after: { status: 'Deactivated' } }))).toBe('critical');
  });

  it('rates failures and access configuration high', () => {
    expect(auditSeverity(rec('UC-IAL-01', 'Failure', { reason: 'InternalError' }))).toBe('high');
    for (const uc of ['UC-AGA-01', 'UC-AGA-02', 'UC-ASS-04']) expect(auditSeverity(rec(uc, 'Success'))).toBe('high');
  });

  it('rates other refusals, modules, reports and failed emails medium; recovery and authorization denials low; the rest info', () => {
    expect(auditSeverity(rec('UC-ASS-03', 'Denied', { reason: 'WrongPassword' }))).toBe('medium');
    expect(auditSeverity(rec('UC-FMG-03', 'Success'))).toBe('medium');
    expect(auditSeverity(rec('UC-OSO-02', 'Success'))).toBe('medium');
    expect(auditSeverity(rec('UC-IAL-01', 'Success', { after: { activation_link: { email_result: 'Failed' } } }))).toBe('medium');
    expect(auditSeverity(rec('UC-AGA-08', 'Success', { after: { failed_activation_emails: 2 } }))).toBe('medium');
    expect(auditSeverity(rec('UC-ASS-02', 'Success'))).toBe('low');
    expect(auditSeverity(rec('UC-AGA-07', 'Denied', { reason: 'NoPermission' }))).toBe('low');
    expect(auditSeverity(rec('UC-IAL-02', 'Success', { after: { status: 'Inactive' } }))).toBe('info');
    expect(auditSeverity(rec(null, 'Success'))).toBe('info');
  });
});
