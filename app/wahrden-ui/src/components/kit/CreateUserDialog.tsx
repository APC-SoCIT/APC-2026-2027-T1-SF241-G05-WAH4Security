import { useMemo, useState } from 'react';
import { useCan } from '../../lib/access';
import { FACILITIES, ROLES, facilityName } from '../../lib/data';
import type { CreateUserInput } from '../../lib/types';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Checkbox, Select, TextInput } from '../ui/Form';

const EMPTY: CreateUserInput = {
  lastName: '', firstName: '', middleName: '', sex: '', birthday: '', email: '', phone: '', designation: '', employer: '',
  region: '', province: '', municipality: '', facilityId: '', roleId: '', dps: false, tac: false,
};

type Errors = Partial<Record<keyof CreateUserInput | 'password' | 'confirm', string>>;

interface Props { open: boolean; onClose: () => void; onCreate: (input: CreateUserInput) => void }

/**
 * Create a user, with the fields the client listed: last name, first name, middle name, sex, birthday, email, number, designation, employer,
 * region, province, municipality, facility, password, confirm password, DPS and TAC. The client has not given password rules, so only
 * "filled in and matching" is checked. DPS is shown as the Data Privacy Statement and TAC as the Terms and Conditions: assumed, to confirm.
 * A Super Admin can pick any facility; a Facility Admin can only add people to their own facility.
 */
export function CreateUserDialog({ open, onClose, onCreate }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Create user" size="wide">
      {open ? <CreateUserForm onClose={onClose} onCreate={onCreate} /> : null}
    </Dialog>
  );
}

function CreateUserForm({ onClose, onCreate }: Omit<Props, 'open'>) {
  const can = useCan();
  const mine = FACILITIES.find((f) => f.id === can.myFacilityId);
  const locked = !can.central && mine !== undefined;
  const [v, setV] = useState<CreateUserInput>(locked && mine
    ? { ...EMPTY, region: mine.region, province: mine.province, municipality: mine.city, facilityId: mine.id }
    : EMPTY);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const set = <K extends keyof CreateUserInput>(k: K, val: CreateUserInput[K]) => { setV((p) => ({ ...p, [k]: val })); setErrors((e) => ({ ...e, [k]: undefined })); };

  const real = useMemo(() => FACILITIES.filter((f) => f.id !== 'f-central'), []);
  const uniq = (xs: string[]) => [...new Set(xs)].sort().map((x) => ({ value: x, label: x }));
  const regions = uniq(real.map((f) => f.region));
  const provinces = uniq(real.filter((f) => f.region === v.region).map((f) => f.province));
  const towns = uniq(real.filter((f) => f.region === v.region && f.province === v.province).map((f) => f.city));
  const facilities = real.filter((f) => f.region === v.region && f.province === v.province && f.city === v.municipality && f.active);
  const roles = ROLES.filter((r) => r.id !== 'supervisory' || can.central);

  const submit = () => {
    const next: Errors = {};
    const need: [keyof CreateUserInput, string][] = [
      ['lastName', 'Enter the last name.'], ['firstName', 'Enter the first name.'], ['middleName', 'Enter the middle name.'], ['sex', 'Choose one.'],
      ['birthday', 'Enter the birthday.'], ['email', 'Enter an email address.'], ['phone', 'Enter a contact number.'], ['designation', 'Enter the designation.'],
      ['employer', 'Enter the employer.'], ['region', 'Choose a region.'], ['province', 'Choose a province.'], ['municipality', 'Choose a municipality.'],
      ['facilityId', 'Choose a facility.'], ['roleId', 'Choose a role.'],
    ];
    for (const [k, msg] of need) if (String(v[k]).trim() === '') next[k] = msg;
    if (!next.email && !/^\S+@\S+\.\S+$/.test(v.email.trim())) next.email = 'Enter a complete email address.';
    if (password === '') next.password = 'Enter a password.';
    if (confirm === '') next.confirm = 'Enter the password again.';
    else if (password !== '' && confirm !== password) next.confirm = 'The two passwords do not match.';
    if (!v.dps) next.dps = 'The person must accept the Data Privacy Statement.';
    if (!v.tac) next.tac = 'The person must accept the Terms and Conditions.';
    setErrors(next);
    if (Object.keys(next).length === 0) { onCreate(v); onClose(); }
  };

  return (
    <>
      <p className="wah-caption">All fields are required. {locked && mine ? `You can add people to ${mine.name} only.` : 'Pick the place first, then the facility.'}</p>
      <div className="wah-grid wah-grid--two">
        <TextInput label="Last name" requirement="required" value={v.lastName} error={errors.lastName} autoComplete="family-name" onChange={(x) => set('lastName', x)} />
        <TextInput label="First name" requirement="required" value={v.firstName} error={errors.firstName} autoComplete="given-name" onChange={(x) => set('firstName', x)} />
        <TextInput label="Middle name" requirement="required" value={v.middleName} error={errors.middleName} autoComplete="additional-name" onChange={(x) => set('middleName', x)} />
        <Select label="Sex" requirement="required" value={v.sex} placeholder="Choose" options={[{ value: 'Female', label: 'Female' }, { value: 'Male', label: 'Male' }]} onChange={(x) => set('sex', x)} />
        <TextInput label="Birthday" requirement="required" value={v.birthday} error={errors.birthday} placeholder="YYYY-MM-DD" autoComplete="bday" onChange={(x) => set('birthday', x)} />
        <TextInput label="Email" requirement="required" type="email" value={v.email} error={errors.email} autoComplete="email" onChange={(x) => set('email', x)} />
        <TextInput label="Number" requirement="required" value={v.phone} error={errors.phone} hint="Mobile or landline." autoComplete="tel" onChange={(x) => set('phone', x)} />
        <TextInput label="Designation" requirement="required" value={v.designation} error={errors.designation} hint="Their position, for example Nurse II." onChange={(x) => set('designation', x)} />
        <TextInput label="Employer" requirement="required" value={v.employer} error={errors.employer} onChange={(x) => set('employer', x)} />
        <Select label="Role" requirement="required" value={v.roleId} placeholder="Choose a role" options={roles.map((r) => ({ value: r.id, label: r.name }))} onChange={(x) => set('roleId', x)} />
        <Select label="Region" requirement="required" value={v.region} placeholder="Choose a region" options={regions}
          onChange={(x) => setV((p) => ({ ...p, region: x, province: '', municipality: '', facilityId: '' }))} />
        <Select label="Province" requirement="required" value={v.province} placeholder={v.region ? 'Choose a province' : 'Choose a region first'} options={provinces}
          onChange={(x) => setV((p) => ({ ...p, province: x, municipality: '', facilityId: '' }))} />
        <Select label="Municipality" requirement="required" value={v.municipality} placeholder={v.province ? 'Choose a municipality' : 'Choose a province first'} options={towns}
          onChange={(x) => setV((p) => ({ ...p, municipality: x, facilityId: '' }))} />
        <Select label="Facility" requirement="required" value={v.facilityId} placeholder={v.municipality ? 'Choose a facility' : 'Choose a municipality first'}
          options={facilities.map((f) => ({ value: f.id, label: f.name }))} onChange={(x) => set('facilityId', x)} />
        <TextInput label="Password" requirement="required" value={password} type="password" autoComplete="new-password" error={errors.password}
          revealable revealed={revealed} onToggleReveal={() => setRevealed((r) => !r)} onChange={(x) => { setPassword(x); setErrors((e) => ({ ...e, password: undefined })); }} />
        <TextInput label="Confirm password" requirement="required" value={confirm} type="password" autoComplete="new-password" error={errors.confirm}
          revealable revealed={revealed} onToggleReveal={() => setRevealed((r) => !r)} onChange={(x) => { setConfirm(x); setErrors((e) => ({ ...e, confirm: undefined })); }} />
      </div>
      {errors.facilityId || errors.region || errors.province || errors.municipality || errors.sex || errors.roleId ? (
        <p className="wah-caption" role="alert">Choose a value for: {[errors.sex && 'sex', errors.roleId && 'role', errors.region && 'region', errors.province && 'province', errors.municipality && 'municipality', errors.facilityId && 'facility'].filter(Boolean).join(', ')}.</p>
      ) : null}
      <Checkbox label="DPS: the person accepts the Data Privacy Statement" checked={v.dps} onChange={(x) => set('dps', x)} />
      {errors.dps ? <p className="wah-caption" role="alert">{errors.dps}</p> : null}
      <Checkbox label="TAC: the person accepts the Terms and Conditions" checked={v.tac} onChange={(x) => set('tac', x)} />
      {errors.tac ? <p className="wah-caption" role="alert">{errors.tac}</p> : null}
      {v.facilityId ? <p className="wah-caption">The account will be created at {facilityName(v.facilityId)} and recorded in the audit log.</p> : null}
      <div className="wah-dialog__actions">
        <Button variant="primary" onClick={submit}>Create user</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </>
  );
}
