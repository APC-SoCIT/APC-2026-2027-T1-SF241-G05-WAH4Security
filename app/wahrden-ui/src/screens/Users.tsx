'use client';

import { useMemo, useState } from 'react';
import { BatchOnboardDialog } from '../components/kit/BatchOnboardDialog';
import { CreateUserDialog } from '../components/kit/CreateUserDialog';
import { UserAccessDialog } from '../components/kit/UserAccessDialog';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { Alert, EmptyState } from '../components/ui/Feedback';
import { Button } from '../components/ui/Button';
import { AccessStatusBadge, Chip } from '../components/ui/Chip';
import { Select, TextInput } from '../components/ui/Form';
import { FilterPill, Subnav } from '../components/ui/Nav';
import { ListRow, PageHeader, SectionCard } from '../components/ui/Surface';
import { useCan } from '../lib/access';
import { NOTIFY_FACILITY, NOTIFY_MAJOR, facilityName, groupName, roleNames } from '../lib/data';
import { formatDate, plural } from '../lib/format';
import { useQuery } from '../lib/router';
import { inScope, useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { apiEnabled, describeWriteError, onboardUserApi, resendActivationApi, setUserStatusApi } from '../lib/api';
import { userBody } from '../lib/apiMap';
import { reloadDirectory, serverRoleId } from '../lib/apiSession';
import type { CreateUserInput, UserAccount } from '../lib/types';

export const ACCESS_TABS = [
  { href: '/access/users', label: 'Users' },
  { href: '/access/roles', label: 'Roles' },
  { href: '/access/facilities', label: 'Facilities' },
];

type Filter = 'all' | 'pending' | 'active' | 'inactive' | 'deactivated' | 'no-recovery';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'pending', label: 'Pending Activation' }, { id: 'active', label: 'Active' }, { id: 'inactive', label: 'Inactive' },
  { id: 'deactivated', label: 'Deactivated' }, { id: 'no-recovery', label: 'No recovery email' },
];
const PAGE_SIZE = 5;

function initialFilter(params: URLSearchParams): Filter {
  const f = params.get('filter');
  return FILTERS.some((x) => x.id === f) ? (f as Filter) : 'all';
}

/** User access: search, filter, sort, and change role or facility access with a reason. */
export function Users() {
  const params = useQuery();
  const { scope, users, dispatch } = useStore();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>(() => initialFilter(params));
  const [sort, setSort] = useState('name-asc');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<UserAccount | null>(null);
  const [creating, setCreating] = useState(false);
  const [batching, setBatching] = useState(false);
  const can = useCan();

  /** With the server connected: change a person's account status there, then read the people again. */
  const saveStatus = async (u: UserAccount, status: 'active' | 'deactivated', reason: string) => {
    try {
      await setUserStatusApi(u.id, status === 'deactivated' ? 'Deactivated' : 'Active', reason);
      dispatch({ type: 'loadUsers', users: await reloadDirectory() });
      toast.show(status === 'deactivated' ? 'info' : 'success', status === 'deactivated' ? 'Account deactivated' : 'Account reactivated',
        `${u.name}. ${status === 'deactivated' ? 'Active sessions were signed out. ' : ''}It is in the audit log.`);
    } catch (e) {
      toast.show('danger', 'Could not change the account', describeWriteError(e));
    }
  };

  /** With the server connected: send the activation link again from the server. */
  const resendLink = async (u: UserAccount) => {
    try {
      await resendActivationApi(u.id);
      dispatch({ type: 'loadUsers', users: await reloadDirectory() });
      toast.show('success', 'Activation link sent', `${u.name} can now activate their account from their email.`);
    } catch (e) {
      toast.show('danger', 'Link not sent', describeWriteError(e));
    }
  };

  /** With the server connected: onboard the person there (it creates the account or adds access to an existing one), then read the people again. */
  const saveNewUser = async (input: CreateUserInput) => {
    try {
      const roleId = await serverRoleId(input.roleId);
      if (!roleId) { toast.show('danger', 'Could not onboard', 'The server has no role with that name yet, so the person cannot be given it.'); return; }
      await onboardUserApi(userBody(input, roleId));
      dispatch({ type: 'loadUsers', users: await reloadDirectory() });
      toast.show('success', 'User onboarded', `${input.firstName} ${input.lastName} is onboarded. A new account stays Pending Activation until the person uses the activation link. It is in the audit log.`);
    } catch (e) {
      toast.show('danger', 'Could not onboard', describeWriteError(e));
    }
  };

  const scoped = inScope(users, scope);
  const noRecovery = scoped.filter((u) => u.recoveryEmail === null && u.status !== 'deactivated' && u.status !== 'pending').length;

  const failedLinks = scoped.filter((u) => u.status === 'pending' && u.activation === 'failed').length;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = scoped.filter((u) => {
      if (filter === 'no-recovery' ? u.recoveryEmail !== null : filter !== 'all' && u.status !== filter) return false;
      if (q === '') return true;
      return [u.name, u.email, facilityName(u.facilityId), roleNames(u.roleIds)].some((s) => s.toLowerCase().includes(q));
    });
    rows.sort((a, b) => {
      if (sort === 'name-desc') return b.name.localeCompare(a.name);
      if (sort === 'recent') return b.lastActive.localeCompare(a.lastActive);
      return a.name.localeCompare(b.name);
    });
    return rows;
  }, [scoped, query, filter, sort]);

  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const start = safePage * PAGE_SIZE;
  const visible = results.slice(start, start + PAGE_SIZE);

  const clear = () => { setQuery(''); setFilter('all'); setPage(0); };

  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Identity governance" description="Everyone with a WAH account across the ecosystem: role, facility and account status. Pending Activation means the person has not yet used their activation link. Inactive means no sign-in for 51 days or more. Deactivated accounts cannot be used." />
      <Subnav label="Access" items={ACCESS_TABS} current="/access/users" />
      <ScopeSwitcher />

      {can.admin ? (
        <div className="wah-pills"><Button variant="primary" onClick={() => setCreating(true)}>Onboard user</Button><Button onClick={() => setBatching(true)}>Onboard users in a batch</Button></div>
      ) : null}

      {failedLinks > 0 && filter !== 'pending' ? (
        <Alert tone="warning" title={`${plural(failedLinks, 'activation link was', 'activation links were')} not delivered`}
          action={<Button onClick={() => { setFilter('pending'); setPage(0); }}>Show these accounts</Button>}>
          These people cannot activate their accounts yet. Check the email address or resend the link.
        </Alert>
      ) : null}

      {noRecovery > 0 && filter !== 'no-recovery' ? (
        <Alert tone="warning" title={`${plural(noRecovery, 'account has', 'accounts have')} no recovery email`}
          action={<Button onClick={() => { setFilter('no-recovery'); setPage(0); }}>Show these accounts</Button>}>
          They can keep working, but they cannot recover access to a forgotten password until a recovery email is registered.
        </Alert>
      ) : null}

      <SectionCard title="All accounts" description="Select a person to change their role or facility, or to change the account status. A reason is required." flush headingId="accounts">
        <div className="wah-searchbar">
          <TextInput label="Search users" icon="search" type="search" value={query} placeholder="Search by name, email, role or facility"
            onChange={(v) => { setQuery(v); setPage(0); }} />
          <div className="wah-pills" role="group" aria-label="Filter by status">
            {FILTERS.map((f) => (
              <FilterPill key={f.id} selected={filter === f.id} onToggle={() => { setFilter(f.id); setPage(0); }}>{f.label}</FilterPill>
            ))}
          </div>
          <Select label="Sort" value={sort} onChange={setSort}
            options={[{ value: 'name-asc', label: 'Name A to Z' }, { value: 'name-desc', label: 'Name Z to A' }, { value: 'recent', label: 'Most recently active' }]} />
        </div>

        {visible.length === 0 ? (
          <EmptyState title="No accounts match" action={<Button onClick={clear}>Clear search and filters</Button>}>
            Try a different name, or clear the filters to see everyone.
          </EmptyState>
        ) : (
          <div className="wah-list" aria-live="polite">
            {visible.map((u) => (
              <ListRow key={u.id} onClick={() => setOpen(u)} title={u.name}
                detail={`${roleNames(u.roleIds)} · ${facilityName(u.facilityId)} · ${groupName(u.group)} · Last active ${formatDate(u.lastActive)}`}
                status={<><AccessStatusBadge status={u.status} />{u.recoveryEmail === null && u.status !== 'pending' ? <Chip tone="warning">No recovery email</Chip> : null}</>} />
            ))}
          </div>
        )}

        <div className="wah-pager">
          <Button size="compact" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>Previous</Button>
          <span className="wah-caption">
            {results.length === 0 ? 'Showing 0 records' : `Showing ${start + 1} to ${start + visible.length} of ${results.length} records`}
          </span>
          <Button size="compact" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}>Next</Button>
        </div>
      </SectionCard>

      <UserAccessDialog
        user={open} onClose={() => setOpen(null)}
        onSave={(u, roleIds, facilityId, reason) => {
          if (apiEnabled) { toast.show('danger', 'Not connected yet', 'Changing access is not connected to the server yet, so nothing was saved.'); return; }
          dispatch({ type: 'updateUser', userId: u.id, roleIds, facilityId, reason });
          const major = facilityId !== u.facilityId || roleIds.includes('supervisory') !== u.roleIds.includes('supervisory') || roleIds.includes('administrator') !== u.roleIds.includes('administrator');
          toast.show('success', 'Access saved', `${u.name} is now ${roleNames(roleIds)} at ${facilityName(facilityId)}. It is in the audit log, and ${major ? NOTIFY_MAJOR : NOTIFY_FACILITY} was notified.`);
        }}
        onResend={(u) => {
          if (apiEnabled) { void resendLink(u); return; }
          dispatch({ type: 'resendActivation', userId: u.id });
          const failed = /\.invalid$|bounce/i.test(u.email);
          toast.show(failed ? 'danger' : 'success', failed ? 'Link not delivered' : 'Activation link sent', failed ? `${u.name}'s email could not be reached. The account stays Pending Activation.` : `${u.name} can now activate their account from their email.`);
        }}
        onSetStatus={(u, status, reason) => {
          if (apiEnabled) { void saveStatus(u, status, reason); return; }
          dispatch({ type: 'setUserStatus', userId: u.id, status, reason });
          toast.show(status === 'deactivated' ? 'info' : 'success', status === 'deactivated' ? 'Account deactivated' : 'Account reactivated', `${u.name}. ${status === 'deactivated' ? 'Active sessions were signed out. ' : ''}It is in the audit log, and ${NOTIFY_MAJOR} was notified.`);
        }}
      />
      <BatchOnboardDialog open={batching} onClose={() => setBatching(false)} onConfirm={(facilityId, rows) => {
        if (apiEnabled) { toast.show('danger', 'Not connected yet', 'Batch onboarding is not connected to the server yet, so nobody was onboarded. Onboard people one at a time instead.'); return; }
        dispatch({ type: 'batchOnboard', facilityId, rows });
        toast.show('success', 'Batch applied', `${rows.length} ${rows.length === 1 ? 'person' : 'people'} onboarded at ${facilityName(facilityId)}. It is in the audit log.`);
      }} />
      <CreateUserDialog open={creating} onClose={() => setCreating(false)} onCreate={(input) => {
        if (apiEnabled) { void saveNewUser(input); return; }
        dispatch({ type: 'createUser', input });
        const reused = users.some((u) => u.email.toLowerCase() === input.email.trim().toLowerCase());
        const failed = !reused && /\.invalid$|bounce/i.test(input.email.trim());
        if (reused) { toast.show('success', 'Access added', `The existing account was reused and now has access at ${facilityName(input.facilityId)}. It is in the audit log.`); return; }
        toast.show(failed ? 'danger' : 'success', failed ? 'Onboarded, link not delivered' : 'User onboarded',
          `${input.firstName} ${input.lastName} is Pending Activation at ${facilityName(input.facilityId)}. ${failed ? 'The activation link could not be delivered, so check the email address and resend it.' : 'An activation link was sent to their email.'} It is in the audit log.`);
      }} />
    </>
  );
}
