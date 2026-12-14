import Link from 'next/link';
import { useCan } from '../../lib/access';
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../../lib/icons';

interface FilterPillProps {
  selected: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** Selected pill gets a check mark plus fill. Wraps onto new rows instead of scrolling sideways. */
export function FilterPill({ selected, onToggle, children }: FilterPillProps) {
  return (
    <button type="button" className="wah-pill" aria-pressed={selected} onClick={onToggle}>
      {selected ? <Icon name="check" small /> : null}
      {children}
    </button>
  );
}

export interface TabDef { id: string; label: string }

interface TabsProps {
  label: string;
  tabs: TabDef[];
  value: string;
  onChange: (id: string) => void;
}

/** Switch between views of the same page. Selected = bold + underline bar. Arrow keys move between tabs. */
export function Tabs({ label, tabs, value, onChange }: TabsProps) {
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((t) => t.id === value);
    let next = index;
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    else return;
    e.preventDefault();
    const target = tabs[next];
    if (!target) return;
    onChange(target.id);
    window.requestAnimationFrame(() => document.getElementById(`tab-${target.id}`)?.focus());
  };
  return (
    <div className="wah-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((t) => (
        <button
          key={t.id} id={`tab-${t.id}`} type="button" role="tab" className="wah-tab" aria-selected={t.id === value}
          aria-controls={`panel-${t.id}`} tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ id, children }: { id: string; children: ReactNode }) {
  return <div id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} tabIndex={0}>{children}</div>;
}

/** Switch between sibling routed views (Users / Roles). Always includes the current view as selected. */
export function Subnav({ label, items, current }: { label: string; items: { href: string; label: string }[]; current: string }) {
  const { open } = useCan();
  const shown = items.filter((i) => open(i.href));
  return (
    <nav aria-label={label} className="wah-tabs">
      {shown.map((i) => (
        <Link
          key={i.href} href={i.href} className="wah-tab" aria-current={i.href === current ? 'page' : undefined}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
