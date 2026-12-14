'use client';

import { PageHeader, SectionCard, ChartCard, StatTile, ListRow, MeterList } from '../components/ui/Surface';
import { Alert, EmptyState } from '../components/ui/Feedback';
import { Chip } from '../components/ui/Chip';
import { LinkButton } from '../components/ui/Button';
import { AuditEventRow, OverdueChip } from '../components/kit/Cards';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { UpdatedNotice } from '../components/kit/UpdatedNotice';
import { useCan } from '../lib/access';
import { FACILITIES, GROUPS } from '../lib/data';
import { formatDate, plural } from '../lib/format';
import { inScope, useStore } from '../lib/store';
import { ownFacility } from '../lib/ownFacility';

const HEALTH = [
  { name: 'Authentication service', uptime: '99.98%', latency: '12 ms', ok: true },
  { name: 'Identity service', uptime: '99.99%', latency: '8 ms', ok: true },
  { name: 'Audit engine', uptime: '100%', latency: '5 ms', ok: true },
  { name: 'Module registry', uptime: '98.1%', latency: '142 ms', ok: false },
  { name: 'Notification service', uptime: '99.7%', latency: '23 ms', ok: true },
];
/** Wireframe gives only the first and last month (28 to 63); months between are an even sample. */
const GROWTH = [{ label: 'Jan', value: 28 }, { label: 'Feb', value: 35 }, { label: 'Mar', value: 42 }, { label: 'Apr', value: 49 }, { label: 'May', value: 56 }, { label: 'Jun', value: 63 }];

/** Command center: governance and system overview. Home dashboard: role greeting, stat tiles, today's queue, needs attention. */
export function Dashboard() {
  const { scope, requests, sessions, audit, modules, users } = useStore();
  const now = new Date();
  const can = useCan();

  const pending = inScope(requests.filter((r) => r.status === 'pending'), scope);
  const activeSessions = inScope(sessions.filter((s) => s.status === 'active'), scope);
  const denied = inScope(audit.filter((a) => a.outcome === 'denied'), scope);
  const scopedModules = modules;
  const modulesOn = scopedModules.filter((m) => m.state === 'on').length;
  const noRecovery = inScope(users.filter((u) => u.recoveryEmail === null && u.status !== 'deactivated' && u.status !== 'pending'), scope);
  const failedModules = scopedModules.filter((m) => m.state === 'config-failed');
  const recent = [...inScope(audit, scope)].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);

  // Everything on this page follows the scope: a Facility Admin sees only their own system (WAHgyu or WAHter), never the whole of WAH.
  const registered = FACILITIES.filter((f) => f.id !== 'f-central' && (scope === 'all' || f.group === scope));
  const activeFacilities = registered.filter((f) => f.active).length;
  const myUsers = users.filter((u) => scope === 'all' || u.group === scope);
  const withRecovery = myUsers.filter((u) => u.recoveryEmail !== null).length;
  const where = scope === 'all' ? 'across WAH' : ownFacility() !== null ? 'at your facility' : 'in your system';
  const usage = modules.map((m) => ({ label: m.name, value: Math.round((m.facilities / Math.max(1, registered.length)) * 100) }));

  return (
    <>
      <PageHeader
        eyebrow={`${scopeLabel(scope)} · ${formatDate(now.toISOString())}`}
        title="Command center"
        description="Everything about the WAH ecosystem in one place: what needs a decision, who is signed in, and how services are doing."
      />
      <ScopeSwitcher />
      <UpdatedNotice />

      {failedModules.length > 0 && can.open('/modules') ? (
        <Alert
          tone="danger" title={`${plural(failedModules.length, 'module', 'modules')} could not be set up`}
          action={<LinkButton href="/modules">Review modules</LinkButton>}
        >
          {failedModules.map((m) => m.name).join(', ')} stays off until setup is retried. Your other records are not affected.
        </Alert>
      ) : null}
      {noRecovery.length > 0 ? (
        <Alert
          tone="warning" title={`${plural(noRecovery.length, 'account has', 'accounts have')} no recovery email`}
          action={<LinkButton href="/access/users?filter=no-recovery">Show these accounts</LinkButton>}
        >
          They can keep working, but they cannot recover access to a forgotten password until a recovery email is registered.
        </Alert>
      ) : null}

      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="approvals" value={String(pending.length)} label="Waiting for approval" href={can.link('/approvals')} />
        <StatTile icon="person" value={String(activeSessions.length)} label="People signed in now" href="/sessions" />
        <StatTile icon="lock" value={String(denied.length)} label="Denied attempts" href="/audit" />
        {can.central ? <StatTile icon="modules" value={`${modulesOn} of ${scopedModules.length}`} label="Modules turned on" href={can.link('/modules')} /> : null}
        <StatTile icon="facility" value={`${activeFacilities} of ${registered.length}`} label={`Facilities active ${where}`} href="/access/facilities" />
        <StatTile icon="people" value={String(myUsers.length)} label={`Accounts ${where}`} href="/access/users" />
        <StatTile icon="success" value={`${withRecovery} of ${myUsers.length}`} label="Accounts with a recovery email" href="/access/users" />
      </div>

      <div className="wah-grid wah-grid--two">
        <SectionCard
          title="Needs your attention"
          description="Requests waiting for a decision, oldest first."
          action={<Chip tone={pending.length > 0 ? 'warning' : 'success'}>{`${pending.length} waiting`}</Chip>}
          flush headingId="attention"
        >
          {pending.length === 0 ? (
            <EmptyState title="Nothing waiting today">New requests will appear here as soon as someone sends them.</EmptyState>
          ) : (
            <div className="wah-list">
              {[...pending].sort((a, b) => a.requestedAt.localeCompare(b.requestedAt)).slice(0, 4).map((r) => (
                <ListRow key={r.id} href={can.link('/approvals')} title={r.title} detail={r.subject}
                  status={<OverdueChip dueAt={r.dueAt} now={now} />} />
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard title="System health" description="Core WAH services. Sample figures." flush headingId="health">
          <div className="wah-list">
            {HEALTH.map((h) => (
              <ListRow key={h.name} title={h.name} detail={`${h.uptime} uptime · ${h.latency} response`}
                status={h.ok ? <Chip tone="success">Healthy</Chip> : <Chip tone="warning" icon="warning">Degraded</Chip>} />
            ))}
          </div>
        </SectionCard>
      </div>

      <div className="wah-grid wah-grid--two">
        {can.central ? <SectionCard title="Module availability" description="Share of facilities that have each module." headingId="usage"><MeterList items={usage} /></SectionCard> : null}
        {can.central ? <ChartCard title="Facility growth" description="Facilities registered by month. Sample figures." data={GROWTH} tableLabel="Facilities by month" labelHead="Month" valueHead="Facilities" /> : null}
      </div>

      <SectionCard title="Systems" description="Facilities and people in WAHgyu and WAHter." flush headingId="groups">
        <div className="wah-list">
          {GROUPS.filter((g) => scope === 'all' || g.id === scope).map((g) => {
            const facs = FACILITIES.filter((f) => f.group === g.id && f.id !== 'f-central');
            const people = users.filter((u) => facs.some((f) => f.id === u.facilityId)).length;
            return (
              <ListRow key={g.id} href="/access/facilities" title={`${g.name} (${g.system})`} detail={`${g.summary} · ${plural(people, 'person', 'people')}`}
                status={<Chip tone="success">{plural(facs.filter((f) => f.active).length, 'facility', 'facilities')} active</Chip>} />
            );
          })}
        </div>
      </SectionCard>

      <SectionCard title="Recent security events" description="Newest first. Every decision is a word plus an icon: Success, Denied or Failure." headingId="events">
        <div className="wah-stack wah-stack--tight">
          {recent.map((e) => <AuditEventRow key={e.id} event={e} />)}
        </div>
      </SectionCard>
    </>
  );
}
