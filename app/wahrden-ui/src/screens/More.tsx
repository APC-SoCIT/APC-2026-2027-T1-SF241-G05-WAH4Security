'use client';

import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { AuditEventRow, SessionRow } from '../components/kit/Cards';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { Alert, EmptyState } from '../components/ui/Feedback';
import { TextInput } from '../components/ui/Form';
import { FilterPill, Subnav } from '../components/ui/Nav';
import { ListRow, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { useCan } from '../lib/access';
import { ApiError, apiEnabled, describeError, terminateSession } from '../lib/api';
import { useActivity } from '../lib/useActivity';
import { plural } from '../lib/format';
import { inScope, useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import type { AuditSeverity, SessionEntry } from '../lib/types';

export const MORE_TABS = [
  { href: '/sessions', label: 'Sessions' },
  { href: '/audit', label: 'Audit log' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/reports', label: 'Reports' },
  { href: '/settings', label: 'Settings' },
];

/** Overflow list of everything else the role can open. */
export function More() {
  const can = useCan();
  return (
    <>
      <PageHeader title="More" description="Everything else you can open in WAHrden." />
      <SectionCard title="Security" description="Who is signed in and what they did." flush headingId="security">
        <div className="wah-list">
          <ListRow href="/sessions" title="Sessions" detail="See who is signed in, on which device and browser, and end a session." />
          <ListRow href="/audit" title="Audit log" detail="Who did what, where, when, how serious it was, and whether access was allowed." />
        </div>
      </SectionCard>
      {can.open('/analytics') ? (
        <SectionCard title="Insight" description="Numbers and reports for governance." flush headingId="insight">
          <div className="wah-list">
            <ListRow href="/analytics" title="Analytics" detail="Sign-in trends, role mix, module availability, devices and security metrics." />
            <ListRow href="/reports" title="Reports" detail="Generate and download governance reports." />
          </div>
        </SectionCard>
      ) : null}
      <SectionCard title="Other" description="Policies." flush headingId="other">
        <div className="wah-list">
          {can.open('/settings') ? <ListRow href="/settings" title="Settings" detail="Sign-in, password, session and security policies." /> : null}
        </div>
      </SectionCard>
    </>
  );
}

export function Sessions() {
  const { scope, sessions, dispatch } = useStore();
  const can = useCan();
  const toast = useToast();
  const { reload, loading } = useActivity('sessions');
  const list = inScope(sessions, scope);
  const end = async (s: SessionEntry) => {
    if (!apiEnabled) { dispatch({ type: 'endSession', id: s.id }); toast.show('success', 'Session ended', `${s.person} was signed out of ${s.device}.`); return; }
    try {
      await terminateSession(s.id);
      await reload();
      toast.show('success', 'Session ended', `${s.person} was signed out of ${s.device}.`);
    } catch (e) {
      const why = e instanceof ApiError ? e.reason ?? e.code : '';
      const text = why === 'SessionAlreadyEnded' ? 'That session has already ended.'
        : why === 'SessionNotFound' ? 'That session is no longer there.'
        : why === 'TargetIsAdministrator' ? 'Only a Super Admin can end an administrator\'s session.'
        : why === 'UseSignOutForOwnSession' ? 'Use Sign out to end your own session.'
        : describeError(e);
      toast.show('danger', 'Session not ended', text);
      void reload();
    }
  };
  const active = list.filter((s) => s.status === 'active');
  const facilities = new Set(active.map((s) => s.facility)).size;
  const devices = new Set(active.map((s) => `${s.device} ${s.browser}`)).size;
  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Session monitoring" description={`${plural(active.length, 'person is', 'people are')} signed in.${can.central ? ' Ending a session signs that person out right away.' : ' Only a Super Admin can end a session.'}`} />
      <Subnav label="More" items={MORE_TABS} current="/sessions" />
      <ScopeSwitcher />
      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="activity" value={String(active.length)} label="Active sessions" />
        <StatTile icon="facility" value={String(facilities)} label="Facilities signed in" />
        <StatTile icon="person" value={String(devices)} label="Devices and browsers" />
      </div>
      {apiEnabled ? <div><Button size="compact" icon="refresh" disabled={loading} onClick={() => { void reload(true); }}>{loading ? 'Refreshing...' : 'Refresh'}</Button></div> : null}
      {list.length === 0 ? <EmptyState title={loading ? 'Loading sessions' : 'Nobody is signed in'}>{loading ? 'Reading the latest sessions from the server.' : 'Sessions will appear here when people sign in.'}</EmptyState> : (
        <div className="wah-grid wah-grid--cards">
          {[...list].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt)).map((s) => (
            <SessionRow key={s.id} session={s} onEnd={can.central ? () => { void end(s); } : undefined} />
          ))}
        </div>
      )}
    </>
  );
}

const SEVERITIES: ('all' | AuditSeverity)[] = ['all', 'critical', 'high', 'medium', 'low', 'info'];

export function AuditLog() {
  const { scope, audit, auditCursor } = useStore();
  const { reload, loadMore, loading } = useActivity('audit');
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
      <Alert tone="info" title="Records are kept and cannot be changed quietly">Audit records are kept for at least 1 year. They are tamper-evident: if a record is ever altered, that change is itself recorded, so it can be traced.</Alert>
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
      {apiEnabled ? <div><Button size="compact" icon="refresh" disabled={loading} onClick={() => { void reload(true); }}>{loading ? 'Refreshing...' : 'Refresh'}</Button></div> : null}
      <p className="wah-caption" aria-live="polite">{plural(list.length, 'event', 'events')}. The log is read-only: events cannot be edited or removed.{apiEnabled ? ' Showing the last 7 days, newest first.' : ''}</p>
      {list.length === 0 ? <EmptyState title={loading ? 'Loading the audit log' : 'Nothing to show'}>{loading ? 'Reading the latest records from the server.' : 'No events match these filters.'}</EmptyState> : (
        <div className="wah-stack wah-stack--tight">{list.map((a) => <AuditEventRow key={a.id} event={a} />)}</div>
      )}
      {apiEnabled && auditCursor ? <div><Button disabled={loading} onClick={() => { void loadMore(); }}>{loading ? 'Loading...' : 'Show older events'}</Button></div> : null}
    </>
  );
}
