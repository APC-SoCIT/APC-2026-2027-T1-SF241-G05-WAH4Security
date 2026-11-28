import { useMemo, useState } from 'react';
import { ReasonDialog } from '../components/kit/ReasonDialog';
import { ScopeSwitcher, scopeLabel } from '../components/kit/ScopeSwitcher';
import { Button } from '../components/ui/Button';
import { Dialog } from '../components/ui/Dialog';
import { Alert } from '../components/ui/Feedback';
import { Checkbox } from '../components/ui/Form';
import { Subnav } from '../components/ui/Nav';
import { PageHeader, SaveBar, SectionCard } from '../components/ui/Surface';
import { GROUPS, PERMISSION_GROUPS, ROLES } from '../lib/data';
import { plural } from '../lib/format';
import { useStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { ACCESS_TABS } from './Users';

/**
 * Role management (RBAC). Pick a role, change what it can do per module, then save once for the whole batch.
 * Checkbox groups (not a wide table) so phones never scroll sideways. Saving needs a reason, like every access change.
 */
const SCOPE_LABEL = { central: 'Central admin', facility: 'Facility admin', service: 'Service user' } as const;

export function Roles() {
  const { scope, users, permissions, dispatch } = useStore();
  const toast = useToast();
  const visibleRoles = ROLES.filter((r) => scope === 'all' || r.groups.includes(scope));
  const [roleId, setRoleId] = useState(visibleRoles[0]?.id ?? 'central-admin');
  const [draft, setDraft] = useState<string[] | null>(null);
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const role = ROLES.find((r) => r.id === roleId) ?? ROLES[0];
  const saved = useMemo(() => permissions[roleId] ?? [], [permissions, roleId]);
  const current = draft ?? saved;
  const changes = draft === null ? 0 : draft.filter((p) => !saved.includes(p)).length + saved.filter((p) => !draft.includes(p)).length;
  const dirty = changes > 0;

  const toggle = (key: string, on: boolean) => {
    const base = draft ?? saved;
    setDraft(on ? [...base, key] : base.filter((k) => k !== key));
  };

  const chooseRole = (id: string) => {
    if (id === roleId) return;
    if (dirty) { setSwitchTo(id); return; }
    setRoleId(id); setDraft(null);
  };

  const groups = GROUPS.filter((g) => scope === 'all' || g.id === scope);

  return (
    <>
      <PageHeader eyebrow={scopeLabel(scope)} title="Roles and permissions" description="Choose a role, then decide what it can view, change and approve. Most roles are shared by WAH4Clinic and WAH4Hospital." />
      <Subnav label="Access" items={ACCESS_TABS} current="/access/roles" />
      <ScopeSwitcher hasUnsavedWork={dirty} />

      <div className="wah-twocol">
        <SectionCard title="Roles" description="Select one to edit." flush headingId="roles">
          <div className="wah-rolelist" role="radiogroup" aria-label="Roles">
            {visibleRoles.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === roleId} className="wah-portal" onClick={() => chooseRole(r.id)}>
                <span className="wah-portal__text">
                  <span className="wah-portal__title">{r.name}</span>
                  <span className="wah-caption">{SCOPE_LABEL[r.scope]} · {plural(users.filter((u) => u.roleId === r.id).length, 'person', 'people')} · {r.summary}</span>
                </span>
              </button>
            ))}
          </div>
        </SectionCard>

        <div className="wah-stack">
          {role ? (
            <Alert tone="info" title={role.name}>{role.summary} Changes apply to everyone with this role.</Alert>
          ) : null}
          {groups.map((g) => {
            const perms = PERMISSION_GROUPS.filter((p) => p.group === g.id);
            return (
              <SectionCard key={g.id} title={g.name} description={`${g.system} modules`} headingId={`perm-${g.id}`}>
                {perms.map((p) => (
                  <fieldset key={p.id} className="wah-choice-group wah-perm">
                    <legend className="wah-perm__name">{p.name}</legend>
                    <div className="wah-perm__choices">
                      {p.actions.map((a) => {
                        const key = `${p.id}:${a.id}`;
                        return <Checkbox key={key} label={a.label} checked={current.includes(key)} onChange={(on) => toggle(key, on)} />;
                      })}
                    </div>
                  </fieldset>
                ))}
              </SectionCard>
            );
          })}
          {dirty ? (
            <SaveBar text={`${plural(changes, 'change', 'changes')} ready to save`} saveLabel="Save permissions" onSave={() => setSaving(true)} onCancel={() => setDraft(null)} />
          ) : null}
        </div>
      </div>

      <ReasonDialog
        open={saving} onClose={() => setSaving(false)} title={`Save permissions for ${role?.name ?? 'this role'}?`} confirmLabel="Save permissions" cancelLabel="Keep editing"
        onConfirm={(reason) => {
          dispatch({ type: 'savePermissions', roleId, perms: current, reason });
          setDraft(null); setSaving(false);
          toast.show('success', 'Permissions saved', `${role?.name ?? 'The role'} was updated. It is in the audit log.`);
        }}
      >
        This changes what everyone with this role can open. {plural(changes, 'change', 'changes')} will be saved together.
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
