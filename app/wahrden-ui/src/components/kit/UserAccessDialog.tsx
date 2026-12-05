import { useState } from 'react';
import { useCan } from '../../lib/access';
import { FACILITIES, NOTIFY_FACILITY, NOTIFY_MAJOR, ROLES, ROLE_ACCESS, facilityName, groupName, roleNames } from '../../lib/data';
import { formatDateTime } from '../../lib/format';
import type { UserAccount } from '../../lib/types';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Feedback';
import { AccessStatusBadge } from '../ui/Chip';
import { Dialog } from '../ui/Dialog';
import { Checkbox, Select, Textarea } from '../ui/Form';
import { FactList } from '../ui/Surface';

interface Props {
  user: UserAccount | null;
  onClose: () => void;
  onSave: (user: UserAccount, roleIds: string[], facilityId: string, reason: string) => void;
  onSetStatus: (user: UserAccount, status: 'deactivated' | 'active', reason: string) => void;
  onResend: (user: UserAccount) => void;
}

/**
 * Core pattern 6 (reason-required actions): ask for a reason before the action, record who/when/why,
 * and name the action on the button. WAH4Security stand-in: "Change account, role and facility access with a reason".
 */
export function UserAccessDialog({ user, onClose, onSave, onSetStatus, onResend }: Props) {
  // The form is keyed by user id so its state resets every time a different person is opened.
  return (
    <Dialog open={user !== null} onClose={onClose} title={user ? `Access for ${user.name}` : 'Access'} size="wide">
      {user ? <UserAccessForm key={user.id} user={user} onClose={onClose} onSave={onSave} onSetStatus={onSetStatus} onResend={onResend} /> : null}
    </Dialog>
  );
}

function UserAccessForm({ user, onClose, onSave, onSetStatus, onResend }: Omit<Props, 'user'> & { user: UserAccount }) {
  const [mode, setMode] = useState<'edit' | 'status'>('edit');
  const can = useCan();
  const [roleIds, setRoleIds] = useState<string[]>(user.roleIds);
  const [facilityId, setFacilityId] = useState(user.facilityId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const canEdit = can.editUser(user);
  const roles = ROLES.filter((r) => r.groups.includes(user.group) && (r.id !== 'supervisory' || can.central));
  const facilities = FACILITIES.filter((f) => f.group === user.group && (f.id !== 'f-central' || user.facilityId === 'f-central'));
  const suspending = user.status !== 'deactivated';
  const sameRoles = [...roleIds].sort().join('|') === [...user.roleIds].sort().join('|');
  const unchanged = sameRoles && facilityId === user.facilityId;
  const noRole = roleIds.length === 0;
  const toggleRole = (id: string, on: boolean) => setRoleIds(on ? [...roleIds, id] : roleIds.filter((r) => r !== id));

  const requireReason = (): boolean => {
    if (reason.trim() === '') { setError('Tell us why. This is kept in the audit log and cannot be undone.'); return false; }
    return true;
  };

  if (mode === 'status') {
    return (
      <>
        <p>
          {suspending
            ? `${user.name} will be signed out everywhere and cannot sign in until the account is reactivated.`
            : `${user.name} will be able to sign in again with the access shown on this page.`}
        </p>
        <Textarea label="Reason" requirement="required" value={reason} error={error} placeholder="Add a short reason"
          onChange={(v) => { setReason(v); setError(''); }} />
        <div className="wah-dialog__actions">
          <Button variant={suspending ? 'danger' : 'primary'} onClick={() => { if (requireReason()) { onSetStatus(user, suspending ? 'deactivated' : 'active', reason.trim()); onClose(); } }}>
            {suspending ? 'Deactivate account' : 'Reactivate account'}
          </Button>
          <Button onClick={() => { setMode('edit'); setReason(''); setError(''); }}>Back</Button>
        </div>
      </>
    );
  }

  return (
    <>
      <FactList facts={[
        { label: 'Email', value: user.email },
        { label: 'Recovery email', value: user.recoveryEmail ?? 'Not registered' },
        { label: 'User ID', value: user.id.toUpperCase() },
        { label: 'System', value: groupName(user.group) },
        { label: user.roleIds.length === 1 ? 'Current role' : 'Current roles', value: roleNames(user.roleIds) },
        { label: 'Modules', value: [...new Set(user.roleIds.flatMap((r) => ROLE_ACCESS[r]?.modules ?? []))].join(', ') || 'Not set' },
        { label: 'What they can do', value: [...new Set(user.roleIds.flatMap((r) => ROLE_ACCESS[r]?.functions ?? []))].join(', ') || 'Not set' },
        ...((user.extraAccess ?? []).length > 0 ? [{ label: 'Also has access at', value: (user.extraAccess ?? []).map((a) => `${facilityName(a.facilityId)} (${roleNames(a.roleIds)})`).join(', ') }] : []),
        { label: 'Last active', value: formatDateTime(user.lastActive) },
      ]} />
      <div><AccessStatusBadge status={user.status} /></div>
      {user.status === 'pending' ? (
        <Alert tone={user.activation === 'failed' ? 'warning' : 'info'} title={user.activation === 'failed' ? 'The activation link was not delivered' : 'Waiting for the person to activate'}
          action={canEdit ? <Button onClick={() => onResend(user)}>Resend activation link</Button> : undefined}>
          {user.activation === 'failed'
            ? 'The link could not reach this email address. The account stays Pending Activation until the person activates it, so check the address and resend.'
            : 'They got a one-time link that expires. They use it to set their own password. Until then the account cannot sign in.'}
        </Alert>
      ) : null}
      {canEdit ? (
        <fieldset className="wah-choice-group wah-perm">
          <legend className="wah-perm__name">Roles (a person can have more than one)</legend>
          <div className="wah-perm__choices">
            {roles.map((r) => <Checkbox key={r.id} label={r.name} checked={roleIds.includes(r.id)} onChange={(on) => toggleRole(r.id, on)} />)}
          </div>
          {noRole ? <p className="wah-caption">Pick at least one role, or deactivate the account instead.</p> : null}
        </fieldset>
      ) : null}
      {canEdit && can.central ? <Select label="Facility" value={facilityId} options={facilities.map((f) => ({ value: f.id, label: f.name }))} onChange={setFacilityId}
        hint={`Currently ${facilityName(user.facilityId)}. Only a Super Admin can move someone to another facility.`} /> : null}
      {canEdit ? (
        <>
        <Textarea label="Reason for the change" requirement="required" value={reason} error={error} placeholder="Add a short reason"
          hint={`Saved with the history: who changed it, when and why. ${can.central ? `${NOTIFY_MAJOR} are told about major changes, and ${NOTIFY_FACILITY} about changes inside the facility.` : `${NOTIFY_FACILITY} is told, and ${NOTIFY_MAJOR} are told about major changes.`}`} onChange={(v) => { setReason(v); setError(''); }} />
        {unchanged ? <p id="why-save" className="wah-caption">Save is off until you change the roles or facility.</p> : null}
        <div className="wah-dialog__actions">
          <Button variant="primary" disabled={unchanged || noRole} describedBy="why-save"
            onClick={() => { if (requireReason()) { onSave(user, roleIds, facilityId, reason.trim()); onClose(); } }}>
            Save access
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={suspending ? 'danger' : 'secondary'} onClick={() => { setMode('status'); setReason(''); setError(''); }}>
            {suspending ? 'Deactivate account' : 'Reactivate account'}
          </Button>
        </div>
        </>
      ) : (
        <>
          <p id="why-readonly" className="wah-caption">You can see this person's access but not change it. A Facility Admin manages their own facility only. Ask a Super Admin or the Tech Team to make this change.</p>
          <div className="wah-dialog__actions"><Button variant="primary" onClick={onClose}>Close</Button></div>
        </>
      )}
    </>
  );
}
