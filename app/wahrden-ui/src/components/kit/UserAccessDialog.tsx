import { useState } from 'react';
import { FACILITIES, ROLES, ROLE_ACCESS, facilityName, groupName, roleName } from '../../lib/data';
import { formatDateTime } from '../../lib/format';
import type { UserAccount } from '../../lib/types';
import { Button } from '../ui/Button';
import { AccessStatusBadge } from '../ui/Chip';
import { Dialog } from '../ui/Dialog';
import { Select, Textarea } from '../ui/Form';
import { FactList } from '../ui/Surface';

interface Props {
  user: UserAccount | null;
  onClose: () => void;
  onSave: (user: UserAccount, roleId: string, facilityId: string, reason: string) => void;
  onSetStatus: (user: UserAccount, status: 'deactivated' | 'active', reason: string) => void;
}

/**
 * Core pattern 6 (reason-required actions): ask for a reason before the action, record who/when/why,
 * and name the action on the button. WAH4Security stand-in: "Change account, role and facility access with a reason".
 */
export function UserAccessDialog({ user, onClose, onSave, onSetStatus }: Props) {
  // The form is keyed by user id so its state resets every time a different person is opened.
  return (
    <Dialog open={user !== null} onClose={onClose} title={user ? `Access for ${user.name}` : 'Access'} size="wide">
      {user ? <UserAccessForm key={user.id} user={user} onClose={onClose} onSave={onSave} onSetStatus={onSetStatus} /> : null}
    </Dialog>
  );
}

function UserAccessForm({ user, onClose, onSave, onSetStatus }: Omit<Props, 'user'> & { user: UserAccount }) {
  const [mode, setMode] = useState<'edit' | 'status'>('edit');
  const [roleId, setRoleId] = useState(user.roleId);
  const [facilityId, setFacilityId] = useState(user.facilityId);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  const roles = ROLES.filter((r) => r.groups.includes(user.group));
  const facilities = FACILITIES.filter((f) => f.group === user.group && (f.id !== 'f-central' || user.facilityId === 'f-central'));
  const suspending = user.status !== 'deactivated';
  const unchanged = roleId === user.roleId && facilityId === user.facilityId;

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
        { label: 'WAH group', value: groupName(user.group) },
        { label: 'Modules for this role', value: ROLE_ACCESS[user.roleId]?.modules.join(', ') ?? 'Not set' },
        { label: 'What the role can do', value: ROLE_ACCESS[user.roleId]?.functions.join(', ') ?? 'Not set' },
        { label: 'Current role', value: roleName(user.roleId) },
        { label: 'Last active', value: formatDateTime(user.lastActive) },
      ]} />
      <div><AccessStatusBadge status={user.status} /></div>
      <Select label="Role" value={roleId} options={roles.map((r) => ({ value: r.id, label: r.name }))} onChange={setRoleId}
        hint={roles.find((r) => r.id === roleId)?.summary} />
      <Select label="Facility" value={facilityId} options={facilities.map((f) => ({ value: f.id, label: f.name }))} onChange={setFacilityId}
        hint={`Currently ${facilityName(user.facilityId)}.`} />
      <Textarea label="Reason for the change" requirement="required" value={reason} error={error} placeholder="Add a short reason"
        hint="Saved with the history: who changed it, when and why." onChange={(v) => { setReason(v); setError(''); }} />
      {unchanged ? <p id="why-save" className="wah-caption">Save is off until you change the role or facility.</p> : null}
      <div className="wah-dialog__actions">
        <Button variant="primary" disabled={unchanged} describedBy="why-save"
          onClick={() => { if (requireReason()) { onSave(user, roleId, facilityId, reason.trim()); onClose(); } }}>
          Save access
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant={suspending ? 'danger' : 'secondary'} onClick={() => { setMode('status'); setReason(''); setError(''); }}>
          {suspending ? 'Deactivate account' : 'Reactivate account'}
        </Button>
      </div>
    </>
  );
}
