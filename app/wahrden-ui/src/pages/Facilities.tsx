import { useMemo, useState } from 'react';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { AuditEventRow } from '../components/kit/Cards';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { EmptyState } from '../components/ui/Feedback';
import { TextInput } from '../components/ui/Form';
import { Subnav, TabPanel, Tabs } from '../components/ui/Nav';
import { FactList, ListRow, MeterList, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { FACILITIES, groupName } from '../lib/data';
import { plural } from '../lib/format';
import { useStore } from '../lib/store';
import type { Facility } from '../lib/types';
import { ACCESS_TABS } from './Users';

const SAMPLE_MODULES = ['Electronic Medical Records', 'Patient Registration', 'Consultation', 'Scheduling', 'Pharmacy', 'Reporting'];
const TABS = [{ id: 'overview', label: 'Overview' }, { id: 'users', label: 'Users' }, { id: 'modules', label: 'Modules' }, { id: 'activity', label: 'Activity' }];

/** Facility governance (wireframe: Facility Governance Center). Read-only registry; facility changes go through the approval flow. */
export function Facilities() {
  const { scope, audit } = useStore();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Facility | null>(null);
  const [tab, setTab] = useState('overview');

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FACILITIES.filter((f) => f.id !== 'f-central' && (scope === 'all' || f.group === scope)
      && (q === '' || f.name.toLowerCase().includes(q) || f.region.toLowerCase().includes(q) || f.type.toLowerCase().includes(q)));
  }, [query, scope]);

  const show = (f: Facility) => { setTab('overview'); setOpen(f); };
  const activity = open ? audit.filter((a) => a.facility === open.name).slice(0, 4) : [];

  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Facility governance" description="Every registered healthcare facility, its administrator, people, modules and compliance score." />
      <Subnav label="Access" items={ACCESS_TABS} current="/access/facilities" />
      <ScopeSwitcher />

      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="facility" value="63" label="Registered facilities" />
        <StatTile icon="success" value="61" label="Active" />
        <StatTile icon="location" value="12" label="Regions covered" />
        <StatTile icon="security" value="91.6%" label="Average compliance score" />
      </div>
      <p className="wah-caption">Totals are sample figures from the wireframe. The list below shows {FACILITIES.length - 1} sample facilities.</p>

      <SectionCard title="Facilities" description="Select a facility to see its details." flush headingId="facilities">
        <div className="wah-searchbar">
          <TextInput label="Search facilities" icon="search" type="search" value={query} placeholder="Search by name, type or region" onChange={setQuery} />
        </div>
        {list.length === 0 ? (
          <EmptyState title="No facilities match" action={<Button onClick={() => setQuery('')}>Clear search</Button>}>Try a different name or region.</EmptyState>
        ) : (
          <div className="wah-list" aria-live="polite">
            {list.map((f) => (
              <ListRow key={f.id} onClick={() => show(f)} title={f.name}
                detail={`${f.code} · ${f.type} · ${f.region} · ${groupName(f.group)} · ${plural(f.users, 'user', 'users')} · ${plural(f.modules, 'module', 'modules')} · Compliance ${f.compliance}%`}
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
                    { label: 'Facility ID', value: open.code }, { label: 'Type', value: open.type }, { label: 'Region', value: open.region },
                    { label: 'WAH group', value: groupName(open.group) }, { label: 'Administrator', value: open.admin },
                    { label: 'Users', value: String(open.users) }, { label: 'Modules on', value: String(open.modules) },
                    { label: 'Status', value: open.active ? 'Active' : 'Inactive' }, { label: 'Compliance score', value: `${open.compliance}%` },
                  ]} />
                  <MeterList items={[{ label: 'Identity governance', value: 98 }, { label: 'Module policy', value: 94 }, { label: 'Audit logging', value: 100 }, { label: 'Two-step sign-in coverage', value: 78 }]} />
                </>
              ) : null}
              {tab === 'users' ? (
                <FactList facts={[
                  { label: 'Doctors', value: String(Math.floor(open.users * 0.3)) }, { label: 'Nurses', value: String(Math.floor(open.users * 0.45)) },
                  { label: 'Staff', value: String(Math.floor(open.users * 0.2)) }, { label: 'Facility admins', value: String(Math.floor(open.users * 0.05)) },
                ]} />
              ) : null}
              {tab === 'modules' ? (
                <div className="wah-list">
                  {SAMPLE_MODULES.slice(0, open.modules).map((m) => <ListRow key={m} title={m} status={<Chip tone="success">On</Chip>} />)}
                  {open.modules > SAMPLE_MODULES.length ? <p className="wah-caption">Plus {open.modules - SAMPLE_MODULES.length} more. See Modules for the full registry.</p> : null}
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
    </>
  );
}
