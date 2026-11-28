import { useState } from 'react';
import { ReasonDialog } from '../components/kit/ReasonDialog';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { Button } from '../components/ui/Button';
import { ModuleStateChip } from '../components/ui/Chip';
import { Dialog } from '../components/ui/Dialog';
import { FactList, PageHeader, SectionCard } from '../components/ui/Surface';
import { GROUPS, groupName } from '../lib/data';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import type { ModuleEntry } from '../lib/types';

/**
 * Multi-group switcher plus WAH module registry (WAH4Clinic, WAH4Hospital, WAH4PCE).
 * Module availability follows Core pattern 1: show the feature, say it is not on, and say who can turn it on.
 * States: Not on, Request sent, On. Never hide it or show a blank page.
 */
export function Modules() {
  const { scope, modules, dispatch } = useStore();
  const toast = useToast();
  const [asking, setAsking] = useState<ModuleEntry | null>(null);
  const [details, setDetails] = useState<ModuleEntry | null>(null);

  const groups = GROUPS.filter((g) => scope === 'all' || g.id === scope);

  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Module registry" description="Every module in each WAH group, and whether it is turned on." />
      <ScopeSwitcher />

      {groups.map((g) => (
        <SectionCard key={g.id} title={`${g.name} (${g.system})`} description={g.summary} headingId={`grp-${g.id}`}>
          <div className="wah-grid wah-grid--cards">
            {modules.filter((m) => m.group === g.id).map((m) => (
              <article key={m.id} className="wah-module" aria-label={m.name}>
                <div className="wah-module__head">
                  <div className="wah-module__body">
                    <h3 className="wah-module__title">{m.name}</h3>
                    <p className="wah-caption">{m.summary}</p>
                  </div>
                  <ModuleStateChip state={m.state} />
                </div>
                {m.state === 'not-on' ? (
                  <p className="wah-module__meta">Not on for {g.name}. Your group administrator can turn it on. Your other records are not affected.</p>
                ) : m.state === 'requested' ? (
                  <p className="wah-module__meta">The other side has to approve this first. We will tell you when they answer.</p>
                ) : (
                  <p className="wah-module__meta">On at {m.facilities} {m.facilities === 1 ? 'facility' : 'facilities'}.</p>
                )}
                <div className="wah-module__foot">
                  {m.state === 'on' ? <Button size="compact" onClick={() => setDetails(m)}>View details</Button> : null}
                  {m.state === 'not-on' ? <Button size="compact" variant="primary" onClick={() => setAsking(m)}>Ask to turn on</Button> : null}
                  {m.state === 'requested' ? (
                    <Button size="compact" onClick={() => { dispatch({ type: 'cancelModuleRequest', moduleId: m.id }); toast.show('info', 'Request cancelled', `${m.name} stays off.`); }}>
                      Cancel the request
                    </Button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </SectionCard>
      ))}

      <ReasonDialog
        open={asking !== null} onClose={() => setAsking(null)} title={asking ? `Ask to turn on ${asking.name}?` : 'Ask to turn on'}
        confirmLabel="Send request" cancelLabel="Keep it off"
        onConfirm={(reason) => {
          if (!asking) return;
          dispatch({ type: 'requestModule', moduleId: asking.id, reason });
          toast.show('success', 'Request sent', `It is waiting in Approvals for ${groupName(asking.group)}.`);
          setAsking(null);
        }}
      >
        Tell us why. It goes to the approval queue first, and the module stays off until someone approves it.
      </ReasonDialog>

      <Dialog open={details !== null} onClose={() => setDetails(null)} title={details?.name ?? 'Module'} actions={<Button variant="primary" onClick={() => setDetails(null)}>Done</Button>}>
        {details ? (
          <>
            <p>{details.summary}</p>
            <FactList facts={[
              { label: 'WAH group', value: groupName(details.group) },
              { label: 'System', value: details.owner },
              { label: 'Status', value: 'On' },
              { label: 'Facilities using it', value: String(details.facilities) },
            ]} />
          </>
        ) : null}
      </Dialog>
    </>
  );
}
