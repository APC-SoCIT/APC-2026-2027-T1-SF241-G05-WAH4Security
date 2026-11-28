import { useState } from 'react';
import { AuditEventRow, SessionRow } from '../components/kit/Cards';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { EmptyState } from '../components/ui/Feedback';
import { FilterPill, Subnav } from '../components/ui/Nav';
import { ListRow, PageHeader, SectionCard } from '../components/ui/Surface';
import { plural } from '../lib/format';
import { inScope, useStore } from '../lib/store';
import { useToast } from '../lib/toast';

const MORE_TABS = [
  { href: '/sessions', label: 'Sessions' },
  { href: '/audit', label: 'Audit log' },
];

/** Overflow list of everything else the role can open. */
export function More() {
  return (
    <>
      <PageHeader title="More" description="Everything else you can open in WAHrden." />
      <SectionCard title="Security" description="Who is signed in and what they did." flush headingId="security">
        <div className="wah-list">
          <ListRow href="/sessions" title="Sessions" detail="See who is signed in and end a session." />
          <ListRow href="/audit" title="Audit log" detail="Who did what, where, when, and whether access was allowed." />
        </div>
      </SectionCard>
    </>
  );
}

export function Sessions() {
  const { scope, sessions, dispatch } = useStore();
  const toast = useToast();
  const list = inScope(sessions, scope);
  const active = list.filter((s) => s.status === 'active').length;
  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Sessions" description={`${plural(active, 'person is', 'people are')} signed in. Ending a session signs that person out right away.`} />
      <Subnav label="Security" items={MORE_TABS} current="/sessions" />
      <ScopeSwitcher />
      {list.length === 0 ? <EmptyState title="Nobody is signed in">Sessions will appear here when people sign in.</EmptyState> : (
        <div className="wah-grid wah-grid--cards">
          {list.map((s) => (
            <SessionRow key={s.id} session={s} onEnd={(id) => { dispatch({ type: 'endSession', id }); toast.show('success', 'Session ended', `${s.person} was signed out of ${s.device}.`); }} />
          ))}
        </div>
      )}
    </>
  );
}

export function AuditLog() {
  const { scope, audit } = useStore();
  const [result, setResult] = useState<'all' | 'success' | 'denied' | 'failure'>('all');
  const list = inScope(audit, scope).filter((a) => result === 'all' || a.outcome === result).sort((a, b) => b.at.localeCompare(a.at));
  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Audit log" description="Newest first. Each event shows its use case, who acted, and an outcome: Success, Denied or Failure." />
      <Subnav label="Security" items={MORE_TABS} current="/audit" />
      <ScopeSwitcher />
      <div className="wah-pills" role="group" aria-label="Filter by result">
        <FilterPill selected={result === 'all'} onToggle={() => setResult('all')}>All</FilterPill>
        <FilterPill selected={result === 'success'} onToggle={() => setResult('success')}>Success</FilterPill>
        <FilterPill selected={result === 'denied'} onToggle={() => setResult('denied')}>Denied</FilterPill>
        <FilterPill selected={result === 'failure'} onToggle={() => setResult('failure')}>Failure</FilterPill>
      </div>
      {list.length === 0 ? <EmptyState title="Nothing to show">No events match this filter.</EmptyState> : (
        <div className="wah-stack wah-stack--tight">{list.map((a) => <AuditEventRow key={a.id} event={a} />)}</div>
      )}
    </>
  );
}
