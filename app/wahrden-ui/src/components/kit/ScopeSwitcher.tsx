import { useState } from 'react';
import { FACILITIES, GROUPS } from '../../lib/data';
import { useStore } from '../../lib/store';
import type { Scope } from '../../lib/types';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../../lib/icons';
import { PortalCard } from '../ui/Surface';

export function scopeLabel(scope: Scope): string {
  return scope === 'all' ? 'All systems' : (GROUPS.find((g) => g.id === scope)?.name ?? scope);
}

/**
 * Core pattern 2: always show the current system and group, with "Switch" next to the name (not in a menu).
 * Asks before switching if there is unsaved work (pass hasUnsavedWork).
 */
export function ScopeSwitcher({ hasUnsavedWork = false }: { hasUnsavedWork?: boolean }) {
  const { scope, dispatch, me } = useStore();
  /** A Facility Admin is limited to one facility (see lib/ownFacility.ts), so the banner names it. */
  const mine = FACILITIES.filter((f) => f.id !== 'f-central');
  const mineName = !me.canSwitchScope && mine.length === 1 ? mine[0]!.name : '';
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Scope>(scope);
  const [confirming, setConfirming] = useState(false);

  const openDialog = () => { setChoice(scope); setConfirming(false); setOpen(true); };
  const apply = () => {
    if (hasUnsavedWork && !confirming) { setConfirming(true); return; }
    dispatch({ type: 'setScope', scope: choice });
    setOpen(false);
  };

  const options: { id: Scope; title: string; description: string }[] = [
    { id: 'all', title: 'All systems', description: 'Governance across WAHgyu and WAHter' },
    ...GROUPS.map((g) => ({ id: g.id as Scope, title: g.name, description: `${g.system}: ${g.summary}` })),
  ];

  return (
    <>
      <div className="wah-scope">
        <div className="wah-scope__text">
          <span className="wah-scope__name">WAHrden · {scopeLabel(scope)}</span>
          <span className="wah-caption">Signed in as {me.name}, {me.role}{me.canSwitchScope ? '' : mineName ? `. You manage ${mineName} only.` : '. You manage this system only.'}</span>
        </div>
        {me.canSwitchScope ? <Button size="compact" onClick={openDialog}>Switch</Button> : null}
      </div>
      <Dialog
        open={open} onClose={() => setOpen(false)} title="Switch system"
        actions={<><Button variant="primary" onClick={apply}>{confirming ? 'Switch and leave unsaved work' : `Switch to ${scopeLabel(choice)}`}</Button><Button onClick={() => setOpen(false)}>Cancel</Button></>}
      >
        <p className="wah-caption">Pick the group you want to manage. Lists, counts and approvals follow your choice.</p>
        <div className="wah-stack wah-stack--tight" role="radiogroup" aria-label="System">
          {options.map((o) => (
            <PortalCard
              key={o.id} icon={o.id === 'all' ? 'security' : o.id === 'wah4h' ? 'facility' : 'home'}
              title={o.title} description={o.description} selected={choice === o.id} onSelect={() => setChoice(o.id)}
            />
          ))}
        </div>
        {confirming ? (
          <p className="wah-caption"><Icon name="warning" small /> You have unsaved work. Switching will leave it behind.</p>
        ) : null}
      </Dialog>
    </>
  );
}
