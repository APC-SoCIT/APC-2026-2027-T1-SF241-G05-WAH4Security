import { useMemo, useState } from 'react';
import { ReasonDialog } from '../components/kit/ReasonDialog';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Alert } from '../components/ui/Feedback';
import { Checkbox } from '../components/ui/Form';
import { Subnav } from '../components/ui/Nav';
import { PageHeader, SaveBar, SectionCard } from '../components/ui/Surface';
import { PERMISSION_ACTIONS, ROLES } from '../lib/data';
import { Icon } from '../lib/icons';
import { plural } from '../lib/format';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { ACCESS_TABS } from './Users';

/**
 * Role and permission governance (wireframe: 6 roles, 8 actions, inheritance). Pick a role, change what it can do, then save once.
 * Editing uses checkboxes so phones never scroll sideways; the all-roles grid below is read-only and prints Yes or No. Saving needs a reason.
 */
const SCOPE_LABEL = { central: 'Central', facility: 'Facility', service: 'Service user' } as const;

const INHERITS: Record<string, string> = {
  'super-admin': 'Inherits: everything',
  'facility-admin': 'Inherits: adds Manage, no Delete',
  doctor: 'Inherits: Read', nurse: 'Inherits: Read', staff: 'Inherits: Read', auditor: 'Read-only, plus Monitor and Export',
};

export function Roles() {
  const { permissions, dispatch } = useStore();
  const toast = useToast();
  const [roleId, setRoleId] = useState(ROLES[0]?.id ?? 'super-admin');
  const [draft, setDraft] = useState<string[] | null>(null);
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const role = ROLES.find((r) => r.id === roleId) ?? ROLES[0];
  const saved = useMemo(() => permissions[roleId] ?? [], [permissions, roleId]);
  const current = draft ?? saved;
  const changes = draft === null ? 0 : draft.filter((p) => !saved.includes(p)).length + saved.filter((p) => !draft.includes(p)).length;
  const dirty = changes > 0;
  const locked = roleId === 'super-admin';

  const toggle = (key: string, on: boolean) => {
    const base = draft ?? saved;
    setDraft(on ? [...base, key] : base.filter((k) => k !== key));
  };

  const chooseRole = (id: string) => {
    if (id === roleId) return;
    if (dirty) { setSwitchTo(id); return; }
    setRoleId(id); setDraft(null);
  };

  const total = ROLES.reduce((a, r) => a + r.population, 0);

  return (
    <>
      <PageHeader eyebrow="All WAH groups" title="Roles and permissions" description={`Central role-based access control. ${ROLES.length} roles, ${total.toLocaleString()} people. Changes apply to everyone with the role.`} />
      <Subnav label="Access" items={ACCESS_TABS} current="/access/roles" />

      <div className="wah-twocol">
        <SectionCard title="Roles" description="Select one to edit." flush headingId="roles">
          <div className="wah-rolelist" role="radiogroup" aria-label="Roles">
            {ROLES.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === roleId} className="wah-portal" onClick={() => chooseRole(r.id)}>
                <span className="wah-portal__text">
                  <span className="wah-portal__title">{r.name}</span>
                  <span className="wah-caption">Level {r.level} · {SCOPE_LABEL[r.scope]} · {plural(r.population, 'person', 'people')} · {r.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </SectionCard>

        <div className="wah-stack">
          {role ? <Alert tone="info" title={role.name}>{role.summary} {INHERITS[role.id] ?? ''}. Changes apply to everyone with this role.</Alert> : null}
          <SectionCard title="What this role can do" description="Tick the actions this role has." headingId="perm-actions">
            {locked ? <p className="wah-caption">The Super Admin role always has every action. It cannot be edited, so nobody can lock themselves out.</p> : null}
            <fieldset className="wah-choice-group wah-perm">
              <legend className="wah-perm__name">Actions</legend>
              <div className="wah-perm__choices">
                {PERMISSION_ACTIONS.map((a) => (
                  <Checkbox key={a} label={a} checked={current.includes(a)} disabled={locked} onChange={(on) => toggle(a, on)} />
                ))}
              </div>
            </fieldset>
          </SectionCard>
          {dirty ? (
            <SaveBar text={`${plural(changes, 'change', 'changes')} ready to save`} saveLabel="Save permissions" onSave={() => setSaving(true)} onCancel={() => setDraft(null)} />
          ) : null}
        </div>
      </div>

      <SectionCard title="All roles at a glance" description="Read-only. Yes means the role has the action." headingId="glance">
        <div className="wah-scroll">
          <table className="wah-matrix">
            <caption className="wah-sr-only">Which actions each role has</caption>
            <thead>
              <tr><th scope="col">Role</th>{PERMISSION_ACTIONS.map((a) => <th key={a} scope="col">{a}</th>)}<th scope="col">Score</th></tr>
            </thead>
            <tbody>
              {ROLES.map((r) => {
                const perms = r.id === roleId ? current : permissions[r.id] ?? [];
                return (
                  <tr key={r.id}>
                    <th scope="row">{r.name}</th>
                    {PERMISSION_ACTIONS.map((a) => (
                      <td key={a}>{perms.includes(a) ? <span className="wah-cell"><Icon name="check" small />Yes</span> : <span className="wah-cell wah-caption">No</span>}</td>
                    ))}
                    <td>{perms.length}/{PERMISSION_ACTIONS.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title="Role inheritance" description="Higher levels include what is below them, with the changes shown." headingId="inherit">
        <div className="wah-hierarchy">
          {ROLES.map((r) => (
            <div key={r.id} className={`wah-hierarchy__node wah-hierarchy__node--${r.level}`}>
              <strong>{r.name}</strong> <span className="wah-caption">Level {r.level} · {INHERITS[r.id]}</span>
            </div>
          ))}
        </div>
      </SectionCard>

      <ReasonDialog
        open={saving} onClose={() => setSaving(false)} title={`Save permissions for ${role?.name ?? 'this role'}?`} confirmLabel="Save permissions" cancelLabel="Keep editing"
        onConfirm={(reason) => {
          dispatch({ type: 'savePermissions', roleId, perms: current, reason });
          setDraft(null); setSaving(false);
          toast.show('success', 'Permissions saved', `${role?.name ?? 'The role'} was updated. It is in the audit log.`);
        }}
      >
        This changes what everyone with this role can do. {plural(changes, 'change', 'changes')} will be saved together.
      </ReasonDialog>

      <Dialog
        open={switchTo !== null} onClose={() => setSwitchTo(null)} title="Leave without saving?"
        actions={<><Button variant="primary" onClick={() => { if (switchTo) { setRoleId(switchTo); setDraft(null); } setSwitchTo(null); }}>Leave without saving</Button><Button onClick={() => setSwitchTo(null)}>Keep editing</Button></>}
      >
        <p>You have {plural(changes, 'unsaved change', 'unsaved changes')} for {role?.name}. Switching roles will discard {changes === 1 ? 'it' : 'them'}.</p>
      </Dialog>
    </>
  );
}
