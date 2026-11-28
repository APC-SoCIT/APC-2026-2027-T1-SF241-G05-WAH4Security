import { useState } from 'react';
import { ReasonDialog } from '../components/kit/ReasonDialog';
import { Button } from '../components/ui/Button';
import { Chip, ModuleHealthChip, ModuleStateChip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { Alert } from '../components/ui/Feedback';
import { Subnav } from '../components/ui/Nav';
import { FactList, MeterList, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { FACILITIES, MATRIX_FACILITIES } from '../lib/data';
import { Icon } from '../lib/icons';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import type { ModuleEntry } from '../lib/types';

export const MODULE_TABS = [
  { href: '/modules', label: 'Registry' },
  { href: '/modules/assignment', label: 'Assignment' },
];

const CATEGORY = { clinical: 'Clinical', operational: 'Operational', analytics: 'Analytics', infrastructure: 'Infrastructure' } as const;

/**
 * Module governance (wireframe: Module Governance Command Center). One registry for the whole ecosystem.
 * Module availability follows Core pattern 1: show the feature, say it is not on, and say who can turn it on.
 * Critical modules cannot be turned off. Turning one off needs a reason; asking to turn one on goes to Approvals first.
 */
export function Modules() {
  const { modules, requests, dispatch } = useStore();
  const hasPending = (id: string) => requests.some((r) => r.category === 'FACILITY_MODULE_CHANGE' && r.moduleId === id && r.status === 'pending');
  const toast = useToast();
  const [asking, setAsking] = useState<ModuleEntry | null>(null);
  const [turningOff, setTurningOff] = useState<ModuleEntry | null>(null);
  const [details, setDetails] = useState<ModuleEntry | null>(null);

  const operational = modules.filter((m) => m.health === 'operational').length;
  const degraded = modules.length - operational;
  const avg = Math.round(modules.reduce((a, m) => a + m.usage, 0) / Math.max(1, modules.length));

  return (
    <>
      <PageHeader eyebrow="All WAH groups" title="Module governance" description={`Every healthcare service in the WAH ecosystem and whether it is on. ${modules.length} registered modules.`} />
      <Subnav label="Modules" items={MODULE_TABS} current="/modules" />

      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="modules" value={String(modules.length)} label="Registered modules" />
        <StatTile icon="success" value={String(operational)} label="Operational" />
        <StatTile icon="warning" value={String(degraded)} label="Degraded" />
        <StatTile icon="activity" value={`${avg}%`} label="Average use" />
      </div>

      <div className="wah-grid wah-grid--cards">
        {modules.map((m) => (
          <article key={m.id} className="wah-module" aria-label={m.name}>
            <div className="wah-module__head">
              <div className="wah-module__body">
                <h3 className="wah-module__title">{m.name}</h3>
                <p className="wah-caption">{m.summary} {m.version} · {CATEGORY[m.category]}</p>
              </div>
              <ModuleStateChip state={m.state === 'not-on' && hasPending(m.id) ? 'requested' : m.state} />
            </div>
            <div className="wah-request__chips">
              <ModuleHealthChip health={m.health} />
              {m.critical ? <Chip tone="info" icon="lock">Critical, always on</Chip> : null}
            </div>
            {m.state === 'config-failed' ? (
              <p className="wah-module__meta">Setup failed, so the module stays off. Your other records are not affected.</p>
            ) : m.state === 'not-on' && hasPending(m.id) ? (
              <p className="wah-module__meta">Waiting in Approvals. The module stays off until the request is approved and applied.</p>
            ) : m.state === 'not-on' ? (
              <p className="wah-module__meta">Not on. Ask for it and a central administrator reviews the request. Your other records are not affected.</p>
            ) : (
              <MeterList items={[{ label: `Use across ${m.facilities} facilities`, value: m.usage, note: `Updated ${m.updated}` }]} />
            )}
            <div className="wah-module__foot">
              {m.state === 'on' ? <Button size="compact" onClick={() => setDetails(m)}>View details</Button> : null}
              {m.state === 'on' && !m.critical ? <Button size="compact" onClick={() => setTurningOff(m)}>Turn off</Button> : null}
              {m.state === 'config-failed' ? (
                <Button size="compact" variant="primary" onClick={() => { dispatch({ type: 'retryModuleSetup', moduleId: m.id }); toast.show('success', 'Module is on', `${m.name} was set up.`); }}>Retry setup</Button>
              ) : null}
              {m.state === 'not-on' && !hasPending(m.id) ? <Button size="compact" variant="primary" onClick={() => setAsking(m)}>Ask to turn on</Button> : null}
              {m.state === 'not-on' && hasPending(m.id) ? (
                <Button size="compact" onClick={() => { dispatch({ type: 'cancelModuleRequest', moduleId: m.id }); toast.show('info', 'Request cancelled', `${m.name} stays off.`); }}>Cancel the request</Button>
              ) : null}
            </div>
          </article>
        ))}
      </div>

      <ReasonDialog
        open={asking !== null} onClose={() => setAsking(null)} title={asking ? `Ask to turn on ${asking.name}?` : 'Ask to turn on'}
        confirmLabel="Send request" cancelLabel="Keep it off"
        onConfirm={(reason) => {
          if (!asking) return;
          dispatch({ type: 'requestModule', moduleId: asking.id, reason });
          toast.show('success', 'Request sent', 'It is waiting in Approvals.');
          setAsking(null);
        }}
      >
        Tell us why. It goes to the approval queue first, and the module stays off until someone approves it.
      </ReasonDialog>

      <ReasonDialog
        open={turningOff !== null} onClose={() => setTurningOff(null)} title={turningOff ? `Turn off ${turningOff.name}?` : 'Turn off'}
        confirmLabel="Turn off module" cancelLabel="Keep it on"
        onConfirm={(reason) => {
          if (!turningOff) return;
          dispatch({ type: 'turnModuleOff', moduleId: turningOff.id, reason });
          toast.show('info', 'Module turned off', `${turningOff.name} is off for every facility. It is in the audit log.`);
          setTurningOff(null);
        }}
      >
        {turningOff ? `${turningOff.name} is on at ${turningOff.facilities} facilities. Turning it off removes it for all of them. Records are kept.` : ''}
      </ReasonDialog>

      <Dialog open={details !== null} onClose={() => setDetails(null)} title={details?.name ?? 'Module'} actions={<Button variant="primary" onClick={() => setDetails(null)}>Done</Button>}>
        {details ? (
          <>
            <p>{details.summary}</p>
            <FactList facts={[
              { label: 'Version', value: details.version }, { label: 'Category', value: CATEGORY[details.category] },
              { label: 'Health', value: details.health === 'operational' ? 'Operational' : 'Degraded' },
              { label: 'Facilities using it', value: String(details.facilities) }, { label: 'Last updated', value: details.updated },
              { label: 'Critical', value: details.critical ? 'Yes, cannot be turned off' : 'No' },
            ]} />
          </>
        ) : null}
      </Dialog>
    </>
  );
}

/** Facility by module activation grid (wireframe: Activation Matrix). Read-only: changes go through requests and approvals. */
export function ModuleAssignment() {
  const { modules } = useStore();
  const cols = modules.slice(0, 8);
  const facilities = MATRIX_FACILITIES.map((id) => FACILITIES.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => Boolean(f));
  return (
    <>
      <PageHeader eyebrow="All WAH groups" title="Module assignment" description="Which module is on at which facility. Yes means it is on there." />
      <Subnav label="Modules" items={MODULE_TABS} current="/modules/assignment" />
      <Alert tone="info" title="Changes go through approval">To change what a facility has, the facility administrator sends a module request. It is reviewed in Approvals, then applied.</Alert>
      <SectionCard title="Facility by module" description="First eight modules, six sample facilities." flush headingId="matrix">
        <div className="wah-scroll">
          <table className="wah-matrix">
            <caption className="wah-sr-only">Modules turned on at each facility</caption>
            <thead><tr><th scope="col">Facility</th>{cols.map((m) => <th key={m.id} scope="col">{m.name}</th>)}</tr></thead>
            <tbody>
              {facilities.map((f, fi) => (
                <tr key={f.id}>
                  <th scope="row">{f.name}</th>
                  {cols.map((m, mi) => (fi < 4 || mi < 5
                    ? <td key={m.id}><span className="wah-cell"><Icon name="check" small />Yes</span></td>
                    : <td key={m.id}><span className="wah-cell wah-caption">No</span></td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </>
  );
}
