import type { ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';
import type { AccountStatus, AuditOutcome, AuditSeverity, ModuleState, SessionStatus } from '../../lib/types';

export type ChipTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';

/** Always a word. Success, Warning and Danger also carry an icon. Colour is never the only signal. */
export function Chip({ tone = 'neutral', icon, children }: { tone?: ChipTone; icon?: IconName; children: ReactNode }) {
  const autoIcon: IconName | undefined = icon ?? (tone === 'success' ? 'success' : tone === 'warning' ? 'warning' : tone === 'danger' ? 'warning' : undefined);
  return (
    <span className={`wah-chip wah-chip--${tone}`}>
      {autoIcon ? <Icon name={autoIcon} small /> : null}
      {children}
    </span>
  );
}

const ACCOUNT: Record<AccountStatus, { tone: ChipTone; icon: IconName; label: string }> = {
  pending: { tone: 'info', icon: 'time', label: 'Pending Activation' },
  active: { tone: 'success', icon: 'success', label: 'Active' },
  inactive: { tone: 'warning', icon: 'time', label: 'Inactive' },
  deactivated: { tone: 'neutral', icon: 'close', label: 'Deactivated' },
};

/** WAH4Security kit: account status. Word plus icon. Pending Activation has not signed in yet. Inactive alone does not deny access; Deactivated does. */
export function AccessStatusBadge({ status }: { status: AccountStatus }) {
  const s = ACCOUNT[status];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

const SESSION: Record<SessionStatus, { tone: ChipTone; icon: IconName; label: string }> = {
  active: { tone: 'success', icon: 'success', label: 'Active' },
  terminated: { tone: 'neutral', icon: 'close', label: 'Ended' },
  expired: { tone: 'neutral', icon: 'time', label: 'Expired' },
  invalidated: { tone: 'warning', icon: 'lock', label: 'Signed out by deactivation' },
};

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  const s = SESSION[status];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

const OUTCOME: Record<AuditOutcome, { tone: ChipTone; icon: IconName; label: string }> = {
  success: { tone: 'success', icon: 'success', label: 'Success' },
  denied: { tone: 'danger', icon: 'close', label: 'Denied' },
  failure: { tone: 'warning', icon: 'warning', label: 'Failure' },
};

/** Audit outcome: Success, Denied or Failure. Word plus icon. */
export function OutcomeBadge({ outcome }: { outcome: AuditOutcome }) {
  const s = OUTCOME[outcome];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

/** ModuleState plus a display-only "requested" state, derived from a pending facility module change. */
export type ModuleDisplayState = ModuleState | 'requested';

const MODULE: Record<ModuleDisplayState, { tone: ChipTone; icon: IconName; label: string }> = {
  on: { tone: 'success', icon: 'success', label: 'On' },
  'not-on': { tone: 'neutral', icon: 'lock', label: 'Not on' },
  requested: { tone: 'warning', icon: 'time', label: 'Request sent' },
  'config-failed': { tone: 'danger', icon: 'warning', label: 'Setup failed' },
};

/** Core pattern 1 states: Not on, Request sent, On, plus Setup failed (Config_Failed). */
export function ModuleStateChip({ state }: { state: ModuleDisplayState }) {
  const s = MODULE[state];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

const SEVERITY: Record<AuditSeverity, { tone: ChipTone; icon: IconName; label: string }> = {
  critical: { tone: 'danger', icon: 'warning', label: 'Critical' },
  high: { tone: 'warning', icon: 'warning', label: 'High' },
  medium: { tone: 'warning', icon: 'info', label: 'Medium' },
  low: { tone: 'info', icon: 'info', label: 'Low' },
  info: { tone: 'neutral', icon: 'info', label: 'Info' },
};

/** Audit severity from the wireframe: Critical, High, Medium, Low, Info. Word plus icon. */
export function SeverityBadge({ severity }: { severity: AuditSeverity }) {
  const s = SEVERITY[severity];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

