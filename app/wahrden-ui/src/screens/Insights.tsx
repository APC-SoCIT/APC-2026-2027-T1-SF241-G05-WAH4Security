'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Alert, EmptyState } from '../components/ui/Feedback';
import { Select, Switch, TextInput } from '../components/ui/Form';
import { Subnav } from '../components/ui/Nav';
import { ChartCard, ListRow, MeterList, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { FACILITIES, ROLES } from '../lib/data';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { MORE_TABS } from './More';

const LOGINS = [
  { label: 'Jan', value: 12400, extra: 320 }, { label: 'Feb', value: 13800, extra: 280 }, { label: 'Mar', value: 15200, extra: 410 },
  { label: 'Apr', value: 11900, extra: 190 }, { label: 'May', value: 14300, extra: 340 }, { label: 'Jun', value: 16800, extra: 210 },
];
const FACILITY_USE = [
  ['Quezon City health center', 92], ['Parañaque general hospital', 90], ['Manila health station', 88], ['Makati community clinic', 84],
  ['Pasig rural health unit', 81], ['Marikina health center', 74], ['Taguig health station', 67],
] as const;
const DEVICES = [
  ['Chrome on Windows', 42], ['Chrome on Android', 18], ['Safari on iOS', 14], ['Edge on Windows', 12], ['Firefox, various', 8], ['Other', 6],
] as const;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SECURITY = [
  { label: 'Brute-force attempts', value: '47', trend: 'Up 12%' }, { label: 'Accounts auto-deactivated', value: '8', trend: 'Up 2' },
  { label: 'Device confirmations', value: '2,841', trend: 'Up 8%' }, { label: 'Policy violations', value: '3', trend: 'Down 4' },
  { label: 'Anomaly detections', value: '12', trend: 'Up 5' }, { label: 'Average response time', value: '1.8 h', trend: 'Down 0.4 h' },
];

/** Deterministic sample so the heatmap does not change on every visit. Busy 08:00 to 17:00 on weekdays. */
function heat(day: number, hour: number): number {
  const wave = 0.55 + 0.45 * Math.sin((day * 7 + hour * 3) % 10);
  return Math.round(500 * (hour > 7 && hour < 18 ? 1 : 0.1) * (day < 5 ? 1 : 0.3) * Math.abs(wave));
}

export function Analytics() {
  const { users, modules } = useStore();
  const roles = ROLES.map((r) => ({ label: r.name, value: users.filter((u) => u.roleIds.includes(r.id)).length }));
  const adoption = modules.map((m) => ({ label: m.name, value: Math.round((m.facilities / (FACILITIES.length - 1)) * 100) }));
  return (
    <>
      <PageHeader eyebrow="All systems" title="Analytics" description="Governance insight across the ecosystem. These are sample figures from the wireframe, not live data." />
      <Subnav label="More" items={MORE_TABS} current="/analytics" />
      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="person" value="3,842" label="Monthly active users, up 8.4%" />
        <StatTile icon="time" value="4h 12m" label="Average session, up 12 min" />
        <StatTile icon="success" value="98.7%" label="Sign-in success, up 0.3%" />
        <StatTile icon="lock" value="97.2%" label="Devices confirmed, up 5.1%" />
      </div>
      <div className="wah-grid wah-grid--two">
        <ChartCard title="Sign-in trends" description="Successful sign-ins by month. Failed sign-ins are in the table." data={LOGINS} tableLabel="Sign-ins by month" labelHead="Month" valueHead="Successful" extraHead="Failed" />
        <ChartCard title="Role distribution" description="Accounts per role." data={roles} tableLabel="Accounts per role" labelHead="Role" valueHead="Accounts" />
      </div>
      <div className="wah-grid wah-grid--two">
        <SectionCard title="Module availability" description="Share of facilities that have each module." headingId="adoption">
          <MeterList items={adoption} />
        </SectionCard>
        <SectionCard title="Facility utilization" description="How much of their assigned modules each facility uses." headingId="utilization">
          <MeterList items={FACILITY_USE.map(([label, value]) => ({ label, value }))} />
        </SectionCard>
      </div>
      <SectionCard title="Hourly sign-in density" description="This week. Darker means more sign-ins. Weekdays 08:00 to 17:00 are busiest." headingId="heat">
        <div className="wah-scroll">
          <div className="wah-heat" role="img" aria-label="Sign-ins are highest on weekdays between 08:00 and 17:00 and low at night and on weekends.">
            {DAYS.map((d, day) => (
              <HeatRow key={d} label={d} cells={Array.from({ length: 24 }, (_, h) => ({ h, v: heat(day, h) }))} />
            ))}
          </div>
        </div>
        <p className="wah-caption">Hover or focus a square for the exact count. Low to high runs light to dark.</p>
      </SectionCard>
      <div className="wah-grid wah-grid--two">
        <SectionCard title="Devices and browsers" description="Share of sign-ins." headingId="devices">
          <MeterList items={DEVICES.map(([label, value]) => ({ label, value }))} />
        </SectionCard>
        <SectionCard title="Security metrics" description="This month, with the change from last month." flush headingId="secmetrics">
          <div className="wah-list">
            {SECURITY.map((m) => <ListRow key={m.label} title={m.value} detail={m.label} status={<Chip>{m.trend}</Chip>} />)}
          </div>
        </SectionCard>
      </div>
    </>
  );
}

function HeatRow({ label, cells }: { label: string; cells: { h: number; v: number }[] }) {
  return (
    <>
      <span className="wah-heat__day wah-caption">{label}</span>
      {cells.map(({ h, v }) => (
        <span key={h} className="wah-heat__cell" title={`${label} ${String(h).padStart(2, '0')}:00, ${v} sign-ins`} style={{ opacity: Math.min(v / 500, 1) * 0.9 + 0.08 }} />
      ))}
    </>
  );
}

interface Report { id: string; name: string; desc: string; category: string; schedule: string; last: string; size: string; ready: boolean }
const REPORTS: Report[] = [
  { id: 'RPT-001', name: 'Access governance report', desc: 'User access rights, role assignments and permission compliance across all facilities.', category: 'Governance', schedule: 'Daily', last: 'Today 08:00', size: '2.4 MB', ready: true },
  { id: 'RPT-002', name: 'Facility activity report', desc: 'Sign-in counts, module use and administrative actions per facility.', category: 'Operations', schedule: 'Daily', last: 'Today 07:00', size: '1.8 MB', ready: true },
  { id: 'RPT-003', name: 'Module utilization report', desc: 'Module adoption rates, usage statistics and performance metrics.', category: 'Modules', schedule: 'Weekly', last: 'Yesterday 23:00', size: '3.1 MB', ready: true },
  { id: 'RPT-004', name: 'Security audit report', desc: 'Security events, failed sign-ins, anomalies and a threat summary.', category: 'Security', schedule: 'Daily', last: 'Today 06:00', size: '4.2 MB', ready: true },
  { id: 'RPT-005', name: 'Authentication report', desc: 'Sign-in success and failure rates, lockouts and sign-in patterns.', category: 'Security', schedule: 'Weekly', last: 'Yesterday 20:00', size: 'Not ready', ready: false },
  { id: 'RPT-006', name: 'User activity report', desc: 'Individual session data, actions performed and activity timeline.', category: 'Users', schedule: 'Monthly', last: 'Two days ago 23:00', size: '8.7 MB', ready: true },
];

export function Reports() {
  const toast = useToast();
  const [busy, setBusy] = useState<string[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string>(REPORTS[0]?.id ?? '');
  const [format, setFormat] = useState('pdf');
  const [facility, setFacility] = useState('all');
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const generate = (r: Report) => {
    setBusy((b) => [...b, r.id]);
    timers.current.push(window.setTimeout(() => {
      setBusy((b) => b.filter((x) => x !== r.id));
      setDone((d) => [...d, r.id]);
      toast.show('success', 'Report ready', `${r.name} was generated. It is in the audit log.`);
    }, 1800));
  };
  const picked = REPORTS.find((r) => r.id === chosen);
  const isReady = (r: Report) => (r.ready || done.includes(r.id)) && !busy.includes(r.id);

  return (
    <>
      <PageHeader eyebrow="All systems" title="Reports" description="Generate and download governance reports. Sample reports: no real file is created in this prototype." />
      <Subnav label="More" items={MORE_TABS} current="/reports" />
      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="document" value="6" label="Reports available" />
        <StatTile icon="calendar" value="3" label="Scheduled daily" />
        <StatTile icon="success" value="4" label="Generated today" />
        <StatTile icon="time" value="2" label="Export requests waiting" />
      </div>
      <div className="wah-grid wah-grid--two">
        <SectionCard title="Available reports" description="Select one to set it up." flush headingId="reports">
          <div className="wah-list">
            {REPORTS.map((r) => (
              <ListRow key={r.id} onClick={() => setChosen(r.id)} title={r.name}
                detail={`${r.desc} ${r.category} · ${r.schedule} · Last: ${r.last}${isReady(r) ? ` · ${r.size}` : ''}`}
                status={busy.includes(r.id) ? <Chip tone="warning" icon="time">Generating</Chip> : isReady(r) ? <Chip tone="success">Ready</Chip> : <Chip tone="warning" icon="time">Not ready</Chip>} />
            ))}
          </div>
        </SectionCard>
        <div className="wah-stack">
          <SectionCard title="Set up the report" description={picked ? picked.name : 'Select a report first.'} headingId="config">
            {picked ? (
              <>
                <Select label="Facility" value={facility} onChange={setFacility} options={[{ value: 'all', label: 'All facilities' }, ...FACILITIES.filter((f) => f.id !== 'f-central').map((f) => ({ value: f.id, label: f.name }))]} />
                <Select label="Format" value={format} onChange={setFormat} options={[{ value: 'pdf', label: 'PDF' }, { value: 'xlsx', label: 'Excel' }, { value: 'csv', label: 'CSV' }]} />
                <div className="wah-request__actions">
                  <Button variant="primary" disabled={busy.includes(picked.id)} onClick={() => generate(picked)}>Generate report</Button>
                  <Button disabled={!isReady(picked)} describedBy="why-dl" onClick={() => toast.show('info', 'Prototype', 'No file is created here. A real build would download the report.')}>Download</Button>
                </div>
                {!isReady(picked) ? <p id="why-dl" className="wah-caption">Download is off until the report is ready.</p> : null}
              </>
            ) : <EmptyState title="Nothing selected">Select a report from the list.</EmptyState>}
          </SectionCard>
          <SectionCard title="Recent exports" description="Last three." flush headingId="exports">
            <div className="wah-list">
              <ListRow title="Security-Audit-2025-06.pdf" detail="Today 08:14 · 4.2 MB" />
              <ListRow title="Access-Gov-June-2025.xlsx" detail="Today 07:02 · 1.1 MB" />
              <ListRow title="User-Activity-May-2025.pdf" detail="Jun 8 23:30 · 8.7 MB" />
            </div>
          </SectionCard>
        </div>
      </div>
    </>
  );
}

/** System settings (wireframe). Not a v10.4 use case yet, so nothing here is saved or applied. */
export function Settings() {
  const [sso, setSso] = useState(true); const [brand, setBrand] = useState(true);
  const [minLen, setMinLen] = useState('12'); const [complex, setComplex] = useState(true); const [history, setHistory] = useState('12'); const [maxAge, setMaxAge] = useState('90');
  const [timeout, setTimeoutMin] = useState('480'); const [extend, setExtend] = useState(true); const [concurrent, setConcurrent] = useState('1'); const [retain, setRetain] = useState('365');
  const [brute, setBrute] = useState(true); const [attempts, setAttempts] = useState('3'); const [lockMin, setLockMin] = useState('1'); const [rate, setRate] = useState(true); const [rpm, setRpm] = useState('500');
  const [geo, setGeo] = useState(true); const [allow, setAllow] = useState(false);
  return (
    <>
      <PageHeader eyebrow="All systems" title="System settings" description="Sign-in, password, session and security policies from the wireframe." />
      <Subnav label="More" items={MORE_TABS} current="/settings" />
      <Alert tone="warning" title="Preview only">System settings are not part of the v10.4 use cases yet. Changes here are not saved or applied, and nothing is written to the audit log. The client has confirmed there is no multi-factor authentication and set the lockout rule (3 wrong passwords, 1 minute, longer each time). The password and session values are still placeholders from the wireframe.</Alert>
      <div className="wah-grid wah-grid--two">
        <SectionCard title="Single sign-on" headingId="sso">
          <Switch label="Single sign-on" checked={sso} onChange={setSso} />
          <p className="wah-caption">WAHrden is the identity provider. WAHgyu and WAHter sign people in through it; no outside provider handles sign-in.</p>
          <Switch label="WAH branding on the sign-in page" checked={brand} onChange={setBrand} />
        </SectionCard>
        <SectionCard title="Password policy" headingId="password">
          <TextInput label="Minimum length" type="text" value={minLen} onChange={setMinLen} />
          <Switch label="Require mixed characters" checked={complex} onChange={setComplex} />
          <TextInput label="Passwords remembered" value={history} onChange={setHistory} />
          <TextInput label="Maximum age (days)" value={maxAge} onChange={setMaxAge} />
        </SectionCard>
        <SectionCard title="Sign-in method" headingId="mfa">
          <p>Email and password only.</p>
          <p className="wah-caption">The client confirmed WAH does not use multi-factor authentication. A forgotten password goes through "Reset it now" on the sign-in page, and anyone still stuck sends a support ticket.</p>
        </SectionCard>
        <SectionCard title="Sessions" headingId="sessions">
          <TextInput label="Timeout (minutes)" value={timeout} onChange={setTimeoutMin} />
          <Switch label="Allow people to extend a session" checked={extend} onChange={setExtend} />
          <TextInput label="Sessions at the same time" value={concurrent} onChange={setConcurrent} />
          <TextInput label="Keep session records (days)" value={retain} onChange={setRetain} />
        </SectionCard>
        <SectionCard title="Security protection" headingId="protection">
          <Switch label="Brute-force protection" checked={brute} onChange={setBrute} />
          <TextInput label="Wrong passwords in a row before sign-in pauses" value={attempts} onChange={setAttempts} />
          <TextInput label="First pause (minutes)" value={lockMin} onChange={setLockMin} />
          <p className="wah-caption">The pause gets longer with each further failed attempt.</p>
          <Switch label="Rate limiting" checked={rate} onChange={setRate} />
          <TextInput label="Requests per minute" value={rpm} onChange={setRpm} />
          <Switch label="Block sign-ins from outside the Philippines" checked={geo} onChange={setGeo} />
          <Switch label="Only allow listed IP addresses" checked={allow} onChange={setAllow} />
        </SectionCard>
      </div>
    </>
  );
}
