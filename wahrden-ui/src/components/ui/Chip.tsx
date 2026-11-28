import type { ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';
import type { AccessStatus, ModuleState, TxnStatus } from '../../lib/types';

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

const ACCESS: Record<AccessStatus, { tone: ChipTone; icon: IconName; label: string }> = {
  active: { tone: 'success', icon: 'success', label: 'Active' },
  pending: { tone: 'warning', icon: 'time', label: 'Pending' },
  suspended: { tone: 'neutral', icon: 'warning', label: 'Suspended' },
  ended: { tone: 'neutral', icon: 'close', label: 'Ended' },
};

/** WAH4Security kit: account, session or access-decision status. Word plus icon. */
export function AccessStatusBadge({ status }: { status: AccessStatus }) {
  const s = ACCESS[status];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

export function DecisionBadge({ result }: { result: 'authorized' | 'denied' }) {
  return result === 'authorized'
    ? <Chip tone="success" icon="success">Authorized</Chip>
    : <Chip tone="danger" icon="close">Denied</Chip>;
}

const TXN: Record<TxnStatus, { tone: ChipTone; icon: IconName; label: string }> = {
  success: { tone: 'success', icon: 'success', label: 'Success' },
  pending: { tone: 'warning', icon: 'time', label: 'Pending' },
  transforming: { tone: 'info', icon: 'refresh', label: 'Transforming' },
  quarantined: { tone: 'warning', icon: 'lock', label: 'Quarantined' },
  failed: { tone: 'danger', icon: 'warning', label: 'Failed' },
};

/** WAH4PCE kit: where a data transfer stands. */
export function TxnStatusBadge({ status }: { status: TxnStatus }) {
  const s = TXN[status];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}

const MODULE: Record<ModuleState, { tone: ChipTone; icon: IconName; label: string }> = {
  on: { tone: 'success', icon: 'success', label: 'On' },
  'not-on': { tone: 'neutral', icon: 'lock', label: 'Not on' },
  requested: { tone: 'warning', icon: 'time', label: 'Request sent' },
};

/** Core pattern 1 states: Not on, Request sent, On. */
export function ModuleStateChip({ state }: { state: ModuleState }) {
  const s = MODULE[state];
  return <Chip tone={s.tone} icon={s.icon}>{s.label}</Chip>;
}
