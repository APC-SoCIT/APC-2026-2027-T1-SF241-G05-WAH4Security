'use client';

import { useState } from 'react';
import { ReasonDialog } from '../components/kit/ReasonDialog';
import { Button } from '../components/ui/Button';
import { ModuleStateChip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { Alert } from '../components/ui/Feedback';
import { Subnav } from '../components/ui/Nav';
import { FactList, MeterList, PageHeader, SectionCard, StatTile } from '../components/ui/Surface';
import { FACILITIES, FACILITY_TYPES, matrixFacilities, TYPE_MODULES, facilityModuleIds } from '../lib/data';
import { ApiError, apiEnabled, describeError, setModuleAvailability } from '../lib/api';
import { useCan } from '../lib/access';
import { Icon } from '../lib/icons';
import { useStore } from '../lib/store';
import { useActivity } from '../lib/useActivity';
import { useToast } from '../lib/toast';
import type { ModuleEntry } from '../lib/types';

export const MODULE_TABS = [
  { href: '/modules', label: 'Registry' },
  { href: '/modules/assignment', label: 'Assignment' },
];

/**
 * Module governance (wireframe: Module Governance Command Center). One registry for the whole ecosystem.
 * Module availability follows Core pattern 1: show the feature, say it is not on, and say who can turn it on.
 * Turning one off needs a reason; asking to turn one on goes to Approvals first.
 */
export function Modules() {
  const { modules, requests, dispatch } = useStore();
  const { reload, loading } = useActivity('modules');
  const toast = useToast();
  const can = useCan();
  const [busy, setBusy] = useState(false);
  const live = apiEnabled && can.central;

  /** With the server connected, a Super Admin's change is sent to it and the registry is read again. */
  const change = async (m: ModuleEntry, status: 'Enabled' | 'Disabled', reason: string | undefined, done: string) => {
    setBusy(true);
    try {
      await setModuleAvailability(m.id, status, reason);
      await reload();
      toast.show('success', done, `${m.name} was updated at every facility. It is in the audit log.`);
    } catch (e) {
      const why = e instanceof ApiError ? e.reason ?? e.code : '';
      toast.show('danger', 'Could not change the module', why === 'StatusUnchanged' ? `${m.name} is already ${status === 'Enabled' ? 'on' : 'off'} at every facility, or no active facility can have it.` : why === 'ModuleInactive' ? `${m.name} is retired and cannot be turned on.` : describeError(e));
    }
    setBusy(false);
  };
  const hasPending = (id: string) => requests.some((r) => r.category === 'FACILITY_MODULE_CHANGE' && r.moduleId === id && r.status === 'pending');
  const [asking, setAsking] = useState<ModuleEntry | null>(null);
  const [turningOff, setTurningOff] = useState<ModuleEntry | null>(null);
  const [details, setDetails] = useState<ModuleEntry | null>(null);

  const clientFacilities = FACILITIES.filter((f) => f.id !== 'f-central').length;
  const turnedOn = modules.filter((m) => m.state === 'on').length;

  return (
    <>
      <PageHeader eyebrow="All systems" title="Module governance" description={`Every healthcare service in the WAH ecosystem and whether it is on. ${modules.length} registered modules.`} />
      <Subnav label="Modules" items={MODULE_TABS} current="/modules" />
      {apiEnabled ? (
        <>
          <Alert tone="info" title="Reading from the server">{live
            ? 'The list and the counts below are the live module registry. Turning a module on or off here changes it at every facility and is saved on the server. Module requests and settings for one facility are not connected yet.'
            : 'The list and the counts below are the live module registry. Turning a module on or off, and module requests, are not connected to the server yet.'}</Alert>
          <div><Button size="compact" icon="refresh" disabled={loading} onClick={() => { void reload(true); }}>{loading ? 'Refreshing...' : 'Refresh'}</Button></div>
        </>
      ) : null}

      <div className="wah-grid wah-grid--tiles">
        <StatTile icon="modules" value={String(modules.length)} label="Registered modules" />
        <StatTile icon="success" value={String(turnedOn)} label="Turned on" />
        <StatTile icon="warning" value={String(modules.length - turnedOn)} label="Off or setup failed" />
        <StatTile icon="facility" value={String(clientFacilities)} label="Facilities" />
      </div>

      <div className="wah-grid wah-grid--cards">
        {modules.map((m) => (
          <article key={m.id} className="wah-module" aria-label={m.name}>
            <div className="wah-module__head">
              <div className="wah-module__body">
                <h3 className="wah-module__title">{m.name}</h3>
                <p className="wah-caption">{m.summary}</p>
              </div>
              <ModuleStateChip state={m.state === 'not-on' && hasPending(m.id) ? 'requested' : m.state} />
            </div>
            {m.state === 'config-failed' ? (
              <p className="wah-module__meta">Setup failed, so the module stays off. Your other records are not affected.</p>
            ) : m.state === 'not-on' && hasPending(m.id) ? (
              <p className="wah-module__meta">Waiting in Approvals. The module stays off until the request is approved and applied.</p>
            ) : m.state === 'not-on' && apiEnabled ? (
              <p className="wah-module__meta">{live ? 'Not on at any facility. Turning it on applies to every active facility.' : 'Not on at any facility.'}</p>
            ) : m.state === 'not-on' ? (
              <p className="wah-module__meta">Not on. Ask for it and a Super Admin reviews the request. Your other records are not affected.</p>
            ) : (
              <MeterList items={[{ label: `Available at ${m.facilities} of ${clientFacilities} facilities`, value: clientFacilities === 0 ? 0 : Math.min(100, Math.round((m.facilities / clientFacilities) * 100)) }]} />
            )}
            <div className="wah-module__foot">
              {m.state === 'on' ? <Button size="compact" onClick={() => setDetails(m)}>View details</Button> : null}
              {m.state === 'on' && (!apiEnabled || live) ? <Button size="compact" disabled={busy} onClick={() => setTurningOff(m)}>Turn off</Button> : null}
              {m.state === 'config-failed' && (!apiEnabled || live) ? (
                <Button size="compact" variant="primary" disabled={busy} onClick={() => { if (live) { void change(m, 'Enabled', undefined, 'Module is on'); return; } dispatch({ type: 'retryModuleSetup', moduleId: m.id }); toast.show('success', 'Module is on', `${m.name} was set up.`); }}>Retry setup</Button>
              ) : null}
              {m.state === 'not-on' && live ? <Button size="compact" variant="primary" disabled={busy} onClick={() => { void change(m, 'Enabled', undefined, 'Module is on'); }}>Turn on for all facilities</Button> : null}
              {m.state === 'not-on' && !hasPending(m.id) && !apiEnabled ? <Button size="compact" variant="primary" onClick={() => setAsking(m)}>Ask to turn on</Button> : null}
              {m.state === 'not-on' && hasPending(m.id) && !apiEnabled ? (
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
          if (live) { void change(turningOff, 'Disabled', reason, 'Module turned off'); setTurningOff(null); return; }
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
              { label: 'Status', value: 'Currently active' },
              { label: 'Facilities that have it', value: `${details.facilities} of ${clientFacilities}` },
              ...(apiEnabled ? [] : [{ label: 'Facility types', value: FACILITY_TYPES.filter((t) => TYPE_MODULES[t].includes(details.id)).join(', ') }]),
            ]} />
          </>
        ) : null}
      </Dialog>
    </>
  );
}

/** Facility by module grid. Availability follows the facility type (questionnaire Section 13). Read-only: changes go through requests and approvals. */
export function ModuleAssignment() {
  const { modules } = useStore();
  const facilities = matrixFacilities().map((id) => FACILITIES.find((f) => f.id === id)).filter((f): f is NonNullable<typeof f> => Boolean(f));
  return (
    <>
      <PageHeader eyebrow="All systems" title="Module assignment" description="Which module is available at which facility. Yes means it is available there." />
      <Subnav label="Modules" items={MODULE_TABS} current="/modules/assignment" />
      <Alert tone="info" title="Changes go through approval">To change what a facility has, the facility administrator sends a module request. It is reviewed in Approvals, then applied.</Alert>
      {apiEnabled ? <Alert tone="info" title="Not connected yet">Which module is on at which facility is not read from the server yet. The Registry page shows the live module list.</Alert> : <SectionCard title="Facility by module" description="Every sample facility. The two YAKAP facility types are still to be confirmed with the client." flush headingId="matrix">
        <div className="wah-scroll">
          <table className="wah-matrix">
            <caption className="wah-sr-only">Modules available at each facility</caption>
            <thead><tr><th scope="col">Facility</th><th scope="col">Type</th>{modules.map((m) => <th key={m.id} scope="col">{m.name}</th>)}</tr></thead>
            <tbody>
              {facilities.map((f) => {
                const has = facilityModuleIds(f);
                return (
                  <tr key={f.id}>
                    <th scope="row">{f.name}</th>
                    <td>{f.type}</td>
                    {modules.map((m) => (has.includes(m.id)
                      ? <td key={m.id}><span className="wah-cell"><Icon name="check" small />Yes</span></td>
                      : <td key={m.id}><span className="wah-cell wah-caption">No</span></td>))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>}
    </>
  );
}
