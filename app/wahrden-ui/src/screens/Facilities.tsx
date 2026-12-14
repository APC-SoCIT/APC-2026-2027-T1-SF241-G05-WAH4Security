'use client';

import { useMemo, useState } from 'react';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { AuditEventRow } from '../components/kit/Cards';
import { Button } from '../components/ui/Button';
import { useToast } from '../lib/toast';
import { AccessStatusBadge, Chip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/Feedback';
import { TextInput } from '../components/ui/Form';
import { Subnav, TabPanel, Tabs } from '../components/ui/Nav';
import { FactList, ListRow, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { FacilityFormDialog } from '../components/kit/FacilityFormDialog';
import { apiEnabled } from '../lib/api';
import { useCan } from '../lib/access';
import { hasAccessAt } from '../lib/onboarding';
import { FACILITIES, ONBOARDING_STEPS, facilityModuleIds, groupName, roleNames } from '../lib/data';
import { plural } from '../lib/format';
import { useStore } from '../lib/store';
import type { Facility } from '../lib/types';
import { ACCESS_TABS } from './Users';

const TABS = [
  { id: 'overview', label: 'Overview' }, { id: 'onboarding', label: 'Onboarding' }, { id: 'users', label: 'Users' },
  { id: 'modules', label: 'Modules' }, { id: 'activity', label: 'Activity' },
];

const onFile = (yes: boolean) => (yes ? 'On file' : 'Not received yet');

/** Facility governance. Read-only registry using the fields the client requires (questionnaire Sections 1 and 2). */
export function Facilities() {
  const { scope, audit, users, modules, facilityRev } = useStore();
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Facility | null>(null);
  const [tab, setTab] = useState('overview');
  const [editing, setEditing] = useState<Facility | 'new' | null>(null);
  const can = useCan();

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FACILITIES.filter((f) => f.id !== 'f-central' && (scope === 'all' || f.group === scope)
      && (q === '' || [f.name, f.type, f.city, f.province, f.region, f.dohCode].some((v) => v.toLowerCase().includes(q))));
  }, [query, scope, facilityRev]);

  // The tiles follow the scope too: a Facility Admin counts only their own system, not all of WAH.
  const registered = FACILITIES.filter((f) => f.id !== 'f-central' && (scope === 'all' || f.group === scope));
  const peopleAt = (id: string) => users.filter((u) => hasAccessAt(u, id));
  const show = (f: Facility) => { setTab('overview'); setOpen(f); };
  const activity = open ? audit.filter((a) => a.facility === open.name).slice(0, 4) : [];

  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Facility governance" description="Every registered healthcare facility, its administrators, people and modules." />
      <Subnav label="Access" items={ACCESS_TABS} current="/access/facilities" />
      <ScopeSwitcher />

      {can.central ? <div className="wah-pills"><Button variant="primary" onClick={() => setEditing('new')}>Onboard facility</Button></div> : null}

      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="facility" value={String(registered.length)} label="Registered facilities" />
        <StatTile icon="success" value={String(registered.filter((f) => f.active).length)} label="Active" />
        <StatTile icon="location" value={String(new Set(registered.map((f) => f.region)).size)} label="Regions" />
        <StatTile icon="people" value={String(registered.reduce((a, f) => a + peopleAt(f.id).length, 0))} label="People with accounts" />
      </div>

      <SectionCard title="Facilities" description="Select a facility to see its details." flush headingId="facilities">
        <div className="wah-searchbar">
          <TextInput label="Search facilities" icon="search" type="search" value={query} placeholder="Search by name, type, municipality, province, region or DOH code" onChange={setQuery} />
        </div>
        {list.length === 0 ? (
          <EmptyState title="No facilities match" action={<Button onClick={() => setQuery('')}>Clear search</Button>}>Try a different name or place.</EmptyState>
        ) : (
          <div className="wah-list" aria-live="polite">
            {list.map((f) => (
              <ListRow key={f.id} onClick={() => show(f)} title={f.name}
                detail={`${f.type} · ${f.city}, ${f.province}, ${f.region} · ${groupName(f.group)} · ${plural(peopleAt(f.id).length, 'person', 'people')} · ${plural(facilityModuleIds(f).length, 'module', 'modules')}`}
                status={f.active ? <Chip tone="success">Active</Chip> : <Chip tone="neutral" icon="close">Inactive</Chip>} />
            ))}
          </div>
        )}
      </SectionCard>

      <Dialog open={open !== null} onClose={() => setOpen(null)} title={open?.name ?? 'Facility'} size="wide" actions={<Button variant="primary" onClick={() => setOpen(null)}>Done</Button>}>
        {open ? (
          <>
            <Tabs label="Facility details" tabs={TABS} value={tab} onChange={setTab} />
            <TabPanel id={tab}>
              {tab === 'overview' ? (
                <>
                <FactList facts={[
                  { label: 'Facility type', value: open.type }, { label: 'System', value: groupName(open.group) },
                  { label: 'Status', value: open.active ? 'Active' : 'Inactive' },
                  { label: 'Address', value: `${open.street}, ${open.barangay}` },
                  { label: 'Region', value: open.region }, { label: 'Province', value: open.province }, { label: 'Municipality', value: open.city },
                  { label: 'Postal code', value: open.postalCode },
                  { label: 'Contact number', value: open.phone }, { label: 'Email address', value: open.email },
                  { label: 'Contact person', value: open.contactPerson },
                  { label: open.admins.length === 1 ? 'Administrator' : 'Administrators', value: open.admins.join(', ') || 'None yet' },
                ]} />
                {can.central ? <div><Button onClick={() => setEditing(open)}>Edit information</Button></div> : null}
                </>
              ) : null}
              {tab === 'onboarding' ? (
                <>
                <p className="wah-caption">Only a Super Admin creates a facility and chooses which modules it can open. How a facility is onboarded:</p>
                <ol className="wah-stack wah-stack--tight" style={{ margin: 0, paddingLeft: '1.25rem' }}>
                  {ONBOARDING_STEPS.map((step) => <li key={step}>{step}</li>)}
                </ol>
                <FactList facts={[
                  { label: 'DOH facility code', value: open.dohCode }, { label: 'PhilHealth accreditation', value: open.philhealthAccreditation },
                  { label: 'PhilHealth Cipherkey', value: onFile(open.documents.cipherkey) },
                  { label: 'Memorandum of Agreement', value: onFile(open.documents.moa) }, { label: 'MOA annexes', value: onFile(open.documents.moaAnnexes) },
                  { label: 'User non-disclosure agreement', value: onFile(open.documents.nda) },
                ]} />
                </>
              ) : null}
              {tab === 'users' ? (
                peopleAt(open.id).length === 0
                  ? <EmptyState title="No accounts yet">People appear here after their onboarding request is approved and applied.</EmptyState>
                  : <div className="wah-list">{peopleAt(open.id).map((u) => <ListRow key={u.id} title={u.name} detail={roleNames(u.roleIds)} status={<AccessStatusBadge status={u.status} />} />)}</div>
              ) : null}
              {tab === 'modules' ? (
                apiEnabled ? <EmptyState title="Not connected yet">The modules this facility has are not read from the server yet. The Modules page lists the live registry.</EmptyState> : <div className="wah-list">
                  {modules.filter((m) => facilityModuleIds(open).includes(m.id)).map((m) => <ListRow key={m.id} title={m.name} status={<Chip tone="success">Available</Chip>} />)}
                </div>
              ) : null}
              {tab === 'activity' ? (
                activity.length === 0
                  ? <EmptyState title="No recent activity">Events for this facility will appear here.</EmptyState>
                  : <div className="wah-stack wah-stack--tight">{activity.map((a) => <AuditEventRow key={a.id} event={a} />)}</div>
              ) : null}
            </TabPanel>
          </>
        ) : null}
      </Dialog>
      <FacilityFormDialog open={editing !== null} facility={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
        onSaved={(f, mode) => {
          if (mode === 'updated') setOpen(f);
          toast.show('success', mode === 'created' ? 'Facility registered' : 'Facility updated', `${f.name} ${mode === 'created' ? 'is now registered' : 'was updated'}. It is in the audit log.`);
        }} />
    </>
  );
}
