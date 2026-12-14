import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'link';

interface ButtonProps {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: 'default' | 'compact';
  type?: 'button' | 'submit';
  block?: boolean;
  icon?: IconName;
  disabled?: boolean;
  /** Core rule: a disabled button must say why, nearby, in words. */
  disabledReason?: string;
  /** Id of a caption the caller renders elsewhere (use inside button rows). */
  describedBy?: string;
  onClick?: () => void;
}

/** One Primary per screen area. Label is a verb. Danger always opens a confirm first (the caller's job). */
export function Button({
  children, variant = 'secondary', size = 'default', type = 'button', block = false, icon, disabled = false, disabledReason, describedBy, onClick,
}: ButtonProps) {
  const reasonId = useId();
  const cls = ['wah-btn', `wah-btn--${variant}`, size === 'compact' ? 'wah-btn--compact' : '', block ? 'wah-btn--block' : ''].filter(Boolean).join(' ');
  return (
    <>
      <button
        type={type} className={cls} disabled={disabled} onClick={onClick}
        aria-describedby={disabled ? (disabledReason ? reasonId : describedBy) : undefined}
      >
        {icon ? <Icon name={icon} /> : null}
        {children}
      </button>
      {disabled && disabledReason ? <span id={reasonId} className="wah-caption">{disabledReason}</span> : null}
    </>
  );
}

interface LinkButtonProps {
  href: string;
  children: ReactNode;
  variant?: ButtonVariant;
  icon?: IconName;
  block?: boolean;
}

export function LinkButton({ href, children, variant = 'secondary', icon, block = false }: LinkButtonProps) {
  const cls = ['wah-btn', `wah-btn--${variant}`, block ? 'wah-btn--block' : ''].filter(Boolean).join(' ');
  return (
    <Link className={cls} href={href}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </Link>
  );
}

interface IconButtonProps {
  icon: IconName;
  /** Accessible name AND tooltip text. Icon-only buttons are only for universal meanings (close, add). */
  label: string;
  style?: 'ghost' | 'outline' | 'primary';
  onClick?: () => void;
}

export function IconButton({ icon, label, style = 'ghost', onClick }: IconButtonProps) {
  const cls = ['wah-iconbtn', style === 'outline' ? 'wah-iconbtn--outline' : '', style === 'primary' ? 'wah-iconbtn--primary' : ''].filter(Boolean).join(' ');
  return (
    <span className="wah-tooltip-host">
      <button type="button" className={cls} aria-label={label} onClick={onClick}>
        <Icon name={icon} />
      </button>
      <span className="wah-tooltip" role="tooltip">{label}</span>
    </span>
  );
}
