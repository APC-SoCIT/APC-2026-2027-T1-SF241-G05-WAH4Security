import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';

export interface MenuEntry {
  label: string;
  icon: IconName;
  onSelect: () => void;
  /** Danger items are last and red, with a words-first label. */
  danger?: boolean;
}

interface DropdownMenuProps {
  trigger: ReactNode;
  triggerLabel: string;
  triggerClassName: string;
  items: MenuEntry[];
  heading?: string;
  placement?: 'up' | 'down';
}

/** Opens with Enter or Space; arrows move; Esc closes and returns focus to the button. 48px rows. */
export function DropdownMenu({ trigger, triggerLabel, triggerClassName, items, heading, placement = 'down' }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const first = host.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus();
    const onDown = (e: MouseEvent) => {
      if (host.current && e.target instanceof Node && !host.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!open) return;
    const nodes = Array.from(host.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    const index = nodes.findIndex((n) => n === document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      nodes[(index + 1) % nodes.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      nodes[(index - 1 + nodes.length) % nodes.length]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="wah-menu-host" ref={host} onKeyDown={onKeyDown}>
      <button
        ref={button} type="button" className={triggerClassName} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={triggerLabel} onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </button>
      {open ? (
        <div id={menuId} className={`wah-menu wah-menu--${placement}`} role="menu" aria-label={triggerLabel}>
          {heading ? <p className="wah-menu__label wah-caption">{heading}</p> : null}
          {items.map((item) => (
            <button
              key={item.label} type="button" role="menuitem" className={`wah-menuitem${item.danger ? ' wah-menuitem--danger' : ''}`}
              onClick={() => { setOpen(false); item.onSelect(); }}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
