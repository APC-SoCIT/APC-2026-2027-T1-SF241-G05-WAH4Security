import { useState } from 'react';
import { AuditEventRow, SessionRow } from '../components/kit/Cards';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/Feedback';
import { TextInput } from '../components/ui/Form';
import { FilterPill, Subnav } from '../components/ui/Nav';
import { ListRow, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { plural } from '../lib/format';
import { inScope, useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import type { AuditSeverity } from '../lib/types';

export const MORE_TABS = [
  { href: '/sessions', label: 'Sessions' },
  { href: '/audit', label: 'Audit log' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/reports', label: 'Reports' },
  { href: '/settings', label: 'Settings' },
];

/** Overflow list of everything else the role can open. */
export function More() {
  return (
    <>
      <PageHeader title="More" description="Everything else you can open in WAHrden." />
      <SectionCard title="Security" description="Who is signed in and what they did." flush headingId="security">
        <div className="wah-list">
          <ListRow href="/sessions" title="Sessions" detail="See who is signed in, how risky each session looks, and end a session." />
          <ListRow href="/audit" title="Audit log" detail="Who did what, where, when, how serious it was, and whether access was allowed." />
        </div>
      </SectionCard>
      <SectionCard title="Insight" description="Numbers and reports for governance." flush headingId="insight">
        <div className="wah-list">
          <ListRow href="/analytics" title="Analytics" detail="Sign-in trends, role mix, module adoption, devices and security metrics." />
          <ListRow href="/reports" title="Reports" detail="Generate and download governance reports." />
        </div>
      </SectionCard>
      <SectionCard title="Other" description="Policies and the personnel view." flush headingId="other">
        <div className="wah-list">
          <ListRow href="/settings" title="Settings" detail="Sign-in, password, session and security policies." />
          <ListRow href="/portal" title="Personnel portal" detail="Preview what healthcare personnel see after signing in." />
        </div>
      </SectionCard>
    </>
  );
}

export function Sessions() {
  const { scope, sessions, dispatch } = useStore();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const list = inScope(sessions, scope);
  const active = list.filter((s) => s.status === 'active');
  const risky = active.filter((s) => s.risk === 'critical' || s.risk === 'high');
  const places = new Set(active.map((s) => s.location)).size;
  const devices = new Set(active.map((s) => s.device)).size;
  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Session monitoring" description={`${plural(active.length, 'person is', 'people are')} signed in. Ending a session signs that person out right away.`} />
      <Subnav label="More" items={MORE_TABS} current="/sessions" />
      <ScopeSwitcher />
      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="activity" value={String(active.length)} label="Active sessions" />
        <StatTile icon="person" value={String(devices)} label="Unique devices" />
        <StatTile icon="location" value={String(places)} label="Locations" />
        <StatTile icon="warning" value={String(risky.length)} label="High or critical risk" />
      </div>
      {risky.length > 0 ? (
        <div><Button variant="danger" onClick={() => setConfirm(true)}>End all high-risk sessions</Button></div>
      ) : null}
      {list.length === 0 ? <EmptyState title="Nobody is signed in">Sessions will appear here when people sign in.</EmptyState> : (
        <div className="wah-grid wah-grid--cards">
          {[...list].sort((a, b) => riskRank(b.risk) - riskRank(a.risk)).map((s) => (
            <SessionRow key={s.id} session={s} onEnd={(id) => { dispatch({ type: 'endSession', id }); toast.show('success', 'Session ended', `${s.person} was signed out of ${s.device}.`); }} />
          ))}
        </div>
      )}
      <Dialog
        open={confirm} onClose={() => setConfirm(false)} title="End all high-risk sessions?"
        actions={<>
          <Button variant="danger" onClick={() => { dispatch({ type: 'endSessions', ids: risky.map((s) => s.id) }); setConfirm(false); toast.show('success', 'Sessions ended', `${plural(risky.length, 'session was', 'sessions were')} ended. It is in the audit log.`); }}>End {plural(risky.length, 'session', 'sessions')}</Button>
          <Button onClick={() => setConfirm(false)}>Keep them</Button>
        </>}
      >
        <p>{risky.map((s) => s.person).join(', ')} will be signed out right away. Unsaved work on those devices may be lost.</p>
      </Dialog>
    </>
  );
}

const RANK = { low: 0, medium: 1, high: 2, critical: 3 } as const;
const riskRank = (r: keyof typeof RANK): number => RANK[r];

const SEVERITIES: ('all' | AuditSeverity)[] = ['all', 'critical', 'high', 'medium', 'low', 'info'];

export function AuditLog() {
  const { scope, audit } = useStore();
  const [result, setResult] = useState<'all' | 'success' | 'denied' | 'failure'>('all');
  const [severity, setSeverity] = useState<'all' | AuditSeverity>('all');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const scoped = inScope(audit, scope);
  const list = scoped
    .filter((a) => (result === 'all' || a.outcome === result) && (severity === 'all' || a.severity === severity)
      && (q === '' || [a.action, a.actor, a.facility, a.detail ?? '', a.useCase].some((s) => s.toLowerCase().includes(q))))
    .sort((a, b) => b.at.localeCompare(a.at));
  const count = (s: AuditSeverity) => scoped.filter((a) => a.severity === s).length;
  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Audit log explorer" description="Newest first. Each event shows its use case, who acted, how serious it is, and an outcome: Success, Denied or Failure." />
      <Subnav label="More" items={MORE_TABS} current="/audit" />
      <ScopeSwitcher />
      <div className="wah-grid wah-grid--tiles">
        {(['critical', 'high', 'medium', 'low', 'info'] as AuditSeverity[]).map((s) => (
          <StatTile key={s} icon={s === 'critical' || s === 'high' ? 'warning' : 'info'} value={String(count(s))} label={`${s[0]?.toUpperCase()}${s.slice(1)} events`} />
        ))}
      </div>
      <TextInput label="Search the log" icon="search" type="search" value={query} placeholder="Search by action, person, facility or use case" onChange={setQuery} />
      <div className="wah-pills" role="group" aria-label="Filter by severity">
        {SEVERITIES.map((s) => (
          <FilterPill key={s} selected={severity === s} onToggle={() => setSeverity(s)}>{s === 'all' ? 'Any severity' : `${s[0]?.toUpperCase()}${s.slice(1)}`}</FilterPill>
        ))}
      </div>
      <div className="wah-pills" role="group" aria-label="Filter by result">
        <FilterPill selected={result === 'all'} onToggle={() => setResult('all')}>All results</FilterPill>
        <FilterPill selected={result === 'success'} onToggle={() => setResult('success')}>Success</FilterPill>
        <FilterPill selected={result === 'denied'} onToggle={() => setResult('denied')}>Denied</FilterPill>
        <FilterPill selected={result === 'failure'} onToggle={() => setResult('failure')}>Failure</FilterPill>
      </div>
      <p className="wah-caption" aria-live="polite">{plural(list.length, 'event', 'events')}. The log is read-only: events cannot be edited or removed.</p>
      {list.length === 0 ? <EmptyState title="Nothing to show">No events match these filters.</EmptyState> : (
        <div className="wah-stack wah-stack--tight">{list.map((a) => <AuditEventRow key={a.id} event={a} />)}</div>
      )}
    </>
  );
}
