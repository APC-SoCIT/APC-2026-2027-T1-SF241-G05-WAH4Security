import { PageHeader, SectionCard, ChartCard, StatTile, ListRow } from '../components/ui/Surface';
import { Alert, EmptyState } from '../components/ui/Feedback';
import { Chip } from '../components/ui/Chip';
import { LinkButton } from '../components/ui/Button';
import { AuditEventRow, OverdueChip } from '../components/kit/Cards';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { UpdatedNotice } from '../components/kit/UpdatedNotice';
import { GROUPS, groupName } from '../lib/data';
import { formatDate, plural } from '../lib/format';
import { inScope, useStore } from '../lib/store';

/** Main governance and system overview. Home dashboard: role greeting, stat tiles, today's queue, needs attention. */
export function Dashboard() {
  const { scope, requests, sessions, audit, modules, users } = useStore();
  const now = new Date();

  const pending = inScope(requests.filter((r) => r.status === 'pending'), scope);
  const activeSessions = inScope(sessions.filter((s) => s.status === 'active'), scope);
  const denied = inScope(audit.filter((a) => a.outcome === 'denied'), scope);
  const scopedModules = inScope(modules, scope);
  const modulesOn = scopedModules.filter((m) => m.state === 'on').length;
  const noRecovery = inScope(users.filter((u) => u.recoveryEmail === null && u.status !== 'deactivated'), scope);
  const failedModules = scopedModules.filter((m) => m.state === 'config-failed');
  const recent = [...inScope(audit, scope)].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);

  const chart = GROUPS.map((g) => ({ label: g.name, value: requests.filter((r) => r.group === g.id && r.status === 'pending').length }));
  const chartData = scope === 'all' ? chart : chart.filter((c) => c.label === groupName(scope));

  return (
    <>
      <PageHeader
        eyebrow={`${scopeLabel(scope)} · ${formatDate(now.toISOString())}`}
        title="Governance overview"
        description="What needs a decision, who is signed in, and how modules are doing across WAH."
      />
      <ScopeSwitcher />
      <UpdatedNotice />

      {failedModules.length > 0 ? (
        <Alert
          tone="danger" title={`${plural(failedModules.length, 'module', 'modules')} could not be set up`}
          action={<LinkButton href="#/modules">Review modules</LinkButton>}
        >
          {failedModules.map((m) => m.name).join(', ')} stays off until setup is retried. Your other records are not affected.
        </Alert>
      ) : null}
      {noRecovery.length > 0 ? (
        <Alert
          tone="warning" title={`${plural(noRecovery.length, 'account has', 'accounts have')} no recovery email`}
          action={<LinkButton href="#/access/users?filter=no-recovery">Show these accounts</LinkButton>}
        >
          They can keep working, but they cannot recover access to a forgotten password until a recovery email is registered.
        </Alert>
      ) : null}

      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="approvals" value={String(pending.length)} label="Waiting for approval" href="/approvals" />
        <StatTile icon="person" value={String(activeSessions.length)} label="People signed in now" href="/sessions" />
        <StatTile icon="lock" value={String(denied.length)} label="Denied attempts" href="/audit" />
        <StatTile icon="modules" value={`${modulesOn} of ${scopedModules.length}`} label="Modules turned on" href="/modules" />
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
                <ListRow key={r.id} href="/approvals" title={r.title} detail={r.subject}
                  status={<OverdueChip dueAt={r.dueAt} now={now} />} />
              ))}
            </div>
          )}
        </SectionCard>

        <ChartCard title="Open requests by group" description="Static sample drawn from this prototype's demo records." data={chartData} tableLabel="Open requests by group" />
      </div>

      <SectionCard title="WAH groups" description="Modules turned on in each group." flush headingId="groups">
        <div className="wah-list">
          {GROUPS.filter((g) => scope === 'all' || g.id === scope).map((g) => {
            const mods = modules.filter((m) => m.group === g.id);
            const on = mods.filter((m) => m.state === 'on').length;
            return (
              <ListRow key={g.id} href="/modules" title={`${g.name} (${g.system})`} detail={g.summary}
                status={<Chip tone={on === mods.length ? 'success' : 'neutral'}>{`${on} of ${mods.length} modules on`}</Chip>} />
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
