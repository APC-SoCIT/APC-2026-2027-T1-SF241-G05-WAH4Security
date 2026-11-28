import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { Chip } from '../components/ui/Chip';
import { Alert } from '../components/ui/Feedback';
import { FactList, ListRow, PageHeader, SectionCard } from '../components/ui/Surface';
import { useToast } from '../lib/toast';

const APPS = [
  { id: 'wah4hospital', name: 'WAHter', desc: 'WAH4Hospital: hospital and outpatient care.', last: 'Today 09:22' },
  { id: 'itr', name: 'Patient ITR', desc: 'Patient treatment record. View only for physicians.', last: 'Today 14:22' },
  { id: 'consultation', name: 'Consultation', desc: 'Health program module.', last: 'Today 13:40' },
  { id: 'ncd', name: 'NCD', desc: 'Health program module.', last: 'Yesterday 16:45' },
];
const NOTES: { tone: 'info' | 'success' | 'warning'; title: string; text: string }[] = [
  { tone: 'info', title: '14:32', text: 'Your session expires in 2 hours. Extend it if you need more time.' },
  { tone: 'success', title: '08:12', text: 'This device was confirmed by email when you signed in.' },
];
const ACTIVITY = [
  ['Opened a Patient ITR record', 'Patient ITR', 'Today 14:22'], ['Completed a consultation', 'Consultation', 'Today 13:40'],
  ['Reviewed an NCD record', 'NCD', 'Yesterday 16:45'],
] as const;

/** Healthcare Personnel Portal (wireframe). Preview of what a physician sees after signing in: launch apps through SSO. */
export function Portal() {
  const toast = useToast();
  const [launching, setLaunching] = useState<string | null>(null);
  const launch = (name: string, id: string) => {
    setLaunching(id);
    window.setTimeout(() => { setLaunching(null); toast.show('info', 'Prototype', `A real build would open ${name} signed in through SSO.`); }, 1200);
  };
  return (
    <>
      <PageHeader eyebrow="Personnel portal preview" title="Good afternoon, Dr. Maria Santos" description="Quezon City Health Department · Physician · Signed in since 08:12 · Session expires in 2h 08m" />
      <Alert tone="info" title="Preview">This is the page healthcare personnel land on. It shows sample data for Dr. Maria Santos.</Alert>
      <SectionCard title="My applications" description="What your physician role can open." headingId="apps">
        <div className="wah-grid wah-grid--cards">
          {APPS.map((a) => (
            <article key={a.id} className="wah-module" aria-label={a.name}>
              <div className="wah-module__head">
                <div className="wah-module__body"><h3 className="wah-module__title">{a.name}</h3><p className="wah-caption">{a.desc}</p></div>
                <Chip tone="success">Available</Chip>
              </div>
              <p className="wah-module__meta">Last opened {a.last}</p>
              <div className="wah-module__foot">
                <Button variant="primary" size="compact" disabled={launching !== null} onClick={() => launch(a.name, a.id)}>
                  {launching === a.id ? 'Signing you in...' : 'Open with SSO'}
                </Button>
              </div>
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
            <FactList facts={[{ label: 'Role', value: 'Physician' }, { label: 'Facility', value: 'Quezon City Health Department' }, { label: 'Device', value: 'Confirmed' }, { label: 'Session', value: 'Active' }]} />
          </SectionCard>
        </div>
      </div>
    </>
  );
}
