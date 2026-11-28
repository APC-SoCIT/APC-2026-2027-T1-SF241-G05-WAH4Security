import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Alert } from '../components/ui/Feedback';
import { FactList, ListRow, PageHeader, SectionCard } from '../components/ui/Surface';
import { useToast } from '../lib/toast';

const APPS = [
  { id: 'wah4clinic', name: 'WAH4Clinic', desc: 'Electronic medical records and clinical operations.', online: true, last: 'Today 09:22' },
  { id: 'wah4hospital', name: 'WAH4Hospital', desc: 'Wards, admissions and inpatient care.', online: true, last: 'Yesterday 16:45' },
  { id: 'scheduling', name: 'Scheduling', desc: 'Appointment and resource scheduling.', online: true, last: 'Today 11:30' },
  { id: 'reporting', name: 'Reporting', desc: 'Health metrics and facility reports.', online: false, last: 'Jun 7 14:00' },
];
const NOTES: { tone: 'info' | 'success' | 'warning'; title: string; text: string }[] = [
  { tone: 'info', title: '14:32', text: 'Your session expires in 2 hours. Extend it if you need more time.' },
  { tone: 'success', title: '09:00', text: 'Electronic medical records was updated to v4.2.1 with new features.' },
  { tone: 'warning', title: '08:00', text: 'Your password expires in 7 days. Please update it.' },
  { tone: 'info', title: 'Yesterday', text: 'Planned maintenance: Reporting, Jun 10, 02:00 to 04:00.' },
];
const ACTIVITY = [
  ['Opened patient record #PAT-28841', 'WAH4Clinic', 'Today 14:22'], ['Completed a consultation', 'WAH4Clinic', 'Today 13:40'],
  ['Scheduled an appointment for Jun 12, 10:00 AM', 'Scheduling', 'Today 11:30'], ['Generated the monthly attendance report', 'Reporting', 'Jun 7 14:00'],
] as const;

/** Healthcare Personnel Portal (wireframe). Preview of what a doctor sees after signing in: launch apps through SSO. */
export function Portal() {
  const toast = useToast();
  const [launching, setLaunching] = useState<string | null>(null);
  const launch = (name: string, id: string) => {
    setLaunching(id);
    window.setTimeout(() => { setLaunching(null); toast.show('info', 'Prototype', `A real build would open ${name} signed in through SSO.`); }, 1200);
  };
  return (
    <>
      <PageHeader eyebrow="Personnel portal preview" title="Good afternoon, Dr. Maria Santos" description="QC Health Department · Doctor · Signed in since 08:12 · Session expires in 2h 08m" />
      <Alert tone="info" title="Preview">This is the page healthcare personnel land on. It shows sample data for Dr. Maria Santos.</Alert>
      <SectionCard title="My applications" description="All assigned apps are available except one in maintenance." headingId="apps">
        <div className="wah-grid wah-grid--cards">
          {APPS.map((a) => (
            <article key={a.id} className="wah-module" aria-label={a.name}>
              <div className="wah-module__head">
                <div className="wah-module__body"><h3 className="wah-module__title">{a.name}</h3><p className="wah-caption">{a.desc}</p></div>
                {a.online ? <Chip tone="success">Online</Chip> : <Chip tone="warning" icon="time">Maintenance</Chip>}
              </div>
              <p className="wah-module__meta">Last opened {a.last}</p>
              <div className="wah-module__foot">
                <Button variant="primary" size="compact" disabled={!a.online || launching !== null} describedBy={a.online ? undefined : `why-${a.id}`} onClick={() => launch(a.name, a.id)}>
                  {launching === a.id ? 'Signing you in...' : 'Open with SSO'}
                </Button>
              </div>
              {!a.online ? <p id={`why-${a.id}`} className="wah-caption">Open is off while this app is in maintenance.</p> : null}
            </article>
          ))}
        </div>
      </SectionCard>
      <div className="wah-grid wah-grid--two">
        <SectionCard title="Recent activity" flush headingId="activity">
          <div className="wah-list">{ACTIVITY.map(([t, app, when]) => <ListRow key={t} title={t} detail={`${app} · ${when}`} />)}</div>
        </SectionCard>
        <div className="wah-stack">
          <SectionCard title="Notifications" headingId="notes">
            <div className="wah-stack wah-stack--tight">{NOTES.map((n) => <Alert key={n.text} tone={n.tone} title={n.title}>{n.text}</Alert>)}</div>
          </SectionCard>
          <SectionCard title="Account" headingId="account">
            <FactList facts={[{ label: 'Role', value: 'Doctor' }, { label: 'Facility', value: 'QC Health Department' }, { label: 'Two-step sign-in', value: 'On' }, { label: 'Session', value: 'Active' }]} />
          </SectionCard>
        </div>
      </div>
    </>
  );
}
