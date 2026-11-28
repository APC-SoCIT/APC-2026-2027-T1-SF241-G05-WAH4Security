import type { ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';
import { useToast } from '../../lib/toast';
import { IconButton } from './Button';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';
const ALERT_ICON: Record<AlertTone, IconName> = { info: 'info', success: 'success', warning: 'warning', danger: 'warning' };

interface AlertProps {
  tone?: AlertTone;
  title: string;
  children?: ReactNode;
  /** Optional action (a Button) that goes straight to the fix. */
  action?: ReactNode;
}

/** In-page message: icon + bold title + plain sentence saying what to do next. Not for transient confirmation (use Toast). */
export function Alert({ tone = 'info', title, children, action }: AlertProps) {
  return (
    <div className={`wah-alert wah-alert--${tone}`}>
      <Icon name={ALERT_ICON[tone]} />
      <div className="wah-alert__body">
        <p className="wah-alert__title">{title}</p>
        {children ? <p className="wah-alert__text">{children}</p> : null}
        {action}
      </div>
    </div>
  );
}

/** Announced to screen readers (role status). Stays 8 seconds or until closed. Never the only place an error appears. */
export function ToastRegion() {
  const { toasts, dismiss } = useToast();
  return (
    <div className="wah-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`wah-alert wah-alert--${t.tone} wah-toast`}>
          <Icon name={ALERT_ICON[t.tone]} />
          <div className="wah-alert__body">
            <p className="wah-alert__title">{t.title}</p>
            <p className="wah-alert__text">{t.text}</p>
          </div>
          <IconButton icon="close" label="Close message" onClick={() => dismiss(t.id)} />
        </div>
      ))}
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

/** Says what is missing and, if possible, what to do about it. */
export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="wah-empty">
      <span className="wah-empty__icon"><Icon name="inbox" /></span>
      <p className="wah-empty__title">{title}</p>
      {children ? <p className="wah-empty__text">{children}</p> : null}
      {action}
    </div>
  );
}

/** Core pattern 8: never show code, file paths or traces. Say what happened, what to do, and give a reference code. */
export function ErrorPanel({ code, onRetry }: { code: string; onRetry: () => void }) {
  return (
    <div className="wah-stack wah-stack--tight" role="alert">
      <Alert tone="danger" title="We could not load this page">
        Something went wrong on our side. Your work is safe. Try again, or give support this code: {code}.
      </Alert>
      <button type="button" className="wah-btn wah-btn--secondary" onClick={onRetry}>Try again</button>
    </div>
  );
}
