import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../../lib/icons';
import { initials } from '../../lib/format';
import { Button } from './Button';

/** Groups related content under one heading with a left accent bar. One heading per card; never nest cards. */
export function SectionCard({ title, description, action, children, flush = false, headingId }: {
  title: string; description?: string; action?: ReactNode; children: ReactNode; flush?: boolean; headingId?: string;
}) {
  return (
    <section className="wah-section" aria-labelledby={headingId}>
      <div className="wah-section__head">
        <div className="wah-section__title-wrap">
          <h2 id={headingId}>{title}</h2>
          {description ? <p className="wah-section__desc">{description}</p> : null}
        </div>
        {action}
      </div>
      <div className={`wah-section__body${flush ? ' wah-section__body--flush' : ''}`}>{children}</div>
    </section>
  );
}

/** One page header: eyebrow (scope and date), one H1, one-line description, optional primary action. */
export function PageHeader({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return (
    <header className="wah-pageheader">
      <div className="wah-pageheader__text">
        {eyebrow ? <p className="wah-pageheader__eyebrow">{eyebrow}</p> : null}
        <h1 id="page-title" tabIndex={-1}>{title}</h1>
        {description ? <p className="wah-caption">{description}</p> : null}
      </div>
      {action}
    </header>
  );
}

/** Number first, label after. The tile links to the filtered list when it can. */
export function StatTile({ icon, value, label, href }: { icon: IconName; value: string; label: string; href?: string }) {
  const body = (
    <>
      <span className="wah-stat__icon"><Icon name={icon} /></span>
      <span>
        <span className="wah-stat__num">{value}</span>
        <br />
        <span className="wah-stat__label">{label}</span>
      </span>
    </>
  );
  return href ? <Link className="wah-stat" href={href}>{body}</Link> : <div className="wah-stat">{body}</div>;
}

interface ListRowProps {
  title: string;
  detail?: string;
  status?: ReactNode;
  onClick?: () => void;
  href?: string;
}

/** Whole row is the target. Details wrap, never truncate. On phone the status moves below the name. */
export function ListRow({ title, detail, status, onClick, href }: ListRowProps) {
  const inner = (
    <>
      <span className="wah-listrow__main">
        <span className="wah-listrow__title">{title}</span>
        {detail ? <span className="wah-listrow__detail">{detail}</span> : null}
      </span>
      {status ? <span className="wah-listrow__status">{status}</span> : null}
      <Icon name="next" />
    </>
  );
  return href
    ? <Link className="wah-listrow" href={href}>{inner}</Link>
    : <button type="button" className="wah-listrow" onClick={onClick}>{inner}</button>;
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  // Decorative when a name sits next to it, so it is hidden from assistive tech.
  return <span className={`wah-avatar${size === 'sm' ? ' wah-avatar--sm' : size === 'lg' ? ' wah-avatar--lg' : ''}`} aria-hidden="true">{initials(name)}</span>;
}

/** A value that is managed somewhere else (for example the facility code is managed in WAH4Security). */
export function ReadOnlyField({ label, value, managedIn }: { label: string; value: string; managedIn: string }) {
  return (
    <div className="wah-readonly">
      <div className="wah-readonly__top">
        <span className="wah-readonly__label">{label}</span>
        <span className="wah-caption">Managed in {managedIn}</span>
      </div>
      <span>{value}</span>
    </div>
  );
}

export function FactList({ facts }: { facts: { label: string; value: string }[] }) {
  return (
    <dl className="wah-factlist">
      {facts.map((f) => (
        <div key={f.label}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Big choice card: icon tile, name, one-line description, chevron. Whole card is one target. Used after sign-in, not on the form. */
export function PortalCard({ icon, title, description, selected, onSelect }: {
  icon: IconName; title: string; description: string; selected: boolean; onSelect: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} className="wah-portal" onClick={onSelect}>
      <span className="wah-portal__icon"><Icon name={icon} /></span>
      <span className="wah-portal__text">
        <span className="wah-portal__title">{title}</span>
        <span className="wah-caption">{description}</span>
      </span>
      {selected ? <Icon name="check" /> : null}
      <Icon name="next" />
    </button>
  );
}

/** Numbered heading for one step in a short flow. Order is shown by the number, not by colour. */
export function StepHeader({ step, title }: { step: number; title: string }) {
  return (
    <div className="wah-stephead">
      <span className="wah-stephead__num" aria-hidden="true">{step}</span>
      <h2>
        <span className="wah-sr-only">Step {step}: </span>
        {title}
      </h2>
    </div>
  );
}

/** Sticky action bar at the bottom of long forms. States why Save is unavailable in words. */
export function SaveBar({ text, saveLabel, onSave, onCancel, disabledReason }: {
  text: string; saveLabel: string; onSave: () => void; onCancel: () => void; disabledReason?: string;
}) {
  return (
    <div className="wah-savebar">
      <p className="wah-savebar__text">{text}</p>
      <div className="wah-row">
        <Button variant="primary" onClick={onSave} disabled={disabledReason !== undefined} disabledReason={disabledReason}>{saveLabel}</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

/** Every bar carries its number and label in text. A table view of the same data is one tap away. */
/** Lets a long word in a narrow bar label break with a hyphen (Techno-logist) instead of running into its neighbour. The hyphen only shows when the word does not fit. */
const softBreak = (label: string): string => label.replace(/[A-Za-z]{7,}/g, (w) => `${w.slice(0, Math.ceil(w.length / 2))}\u00AD${w.slice(Math.ceil(w.length / 2))}`);

export function ChartCard({ title, description, data, tableLabel, labelHead = 'Group', valueHead = 'Requests', extraHead }: {
  title: string; description: string; data: { label: string; value: number; extra?: number }[]; tableLabel: string;
  labelHead?: string; valueHead?: string; extraHead?: string;
}) {
  const [table, setTable] = useState(false);
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <SectionCard
      title={title} description={description}
      action={<Button size="compact" onClick={() => setTable((t) => !t)}>{table ? 'Show chart' : 'Show table'}</Button>}
    >
      {table ? (
        <table className="wah-table">
          <caption className="wah-sr-only">{tableLabel}</caption>
          <thead><tr><th scope="col">{labelHead}</th><th scope="col">{valueHead}</th>{extraHead ? <th scope="col">{extraHead}</th> : null}</tr></thead>
          <tbody>{data.map((d) => <tr key={d.label}><th scope="row">{d.label}</th><td>{d.value.toLocaleString()}</td>{extraHead ? <td>{(d.extra ?? 0).toLocaleString()}</td> : null}</tr>)}</tbody>
        </table>
      ) : (
        <div className="wah-bars" role="img" aria-label={`${tableLabel}: ${data.map((d) => `${d.label} ${d.value}`).join(', ')}`}>
          {data.map((d) => (
            <div key={d.label} className="wah-bar">
              <span className="wah-bar__value">{d.value.toLocaleString()}</span>
              <span className="wah-bar__fill" style={{ height: `${(d.value / max) * 100}%` }} />
              <span className="wah-bar__label">{softBreak(d.label)}</span>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

/** A labelled list of meters. The number is always printed, so the bar is never the only signal. */
export function MeterList({ items, unit = '%' }: { items: { label: string; value: number; note?: string }[]; unit?: string }) {
  return (
    <ul className="wah-meters">
      {items.map((m) => (
        <li key={m.label} className="wah-meter">
          <div className="wah-meter__top"><span>{m.label}</span><strong>{m.value}{unit}</strong></div>
          <div className="wah-meter__track" role="img" aria-label={`${m.label}: ${m.value}${unit}`}><span className="wah-meter__fill" style={{ width: `${Math.min(100, Math.max(0, m.value))}%` }} /></div>
          {m.note ? <span className="wah-caption">{m.note}</span> : null}
        </li>
      ))}
    </ul>
  );
}
