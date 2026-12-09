import { useMemo, useState } from 'react';
import { useCan } from '../../lib/access';
import { DESIGNATIONS, SEX_CHOICES, SUFFIXES, birthdayProblem, hasAccessAt, phoneProblem } from '../../lib/onboarding';
import { useStore } from '../../lib/store';
import { FACILITIES, ROLES, facilityName } from '../../lib/data';
import type { CreateUserInput } from '../../lib/types';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Alert } from '../ui/Feedback';
import { Checkbox, Select, TextInput } from '../ui/Form';

const EMPTY: CreateUserInput = {
  lastName: '', firstName: '', middleName: '', suffix: '', preferredName: '', employeeId: '', employmentStatus: '', sex: '', birthday: '', email: '', phone: '', designation: '', employer: '',
  region: '', province: '', municipality: '', facilityId: '', roleId: '', dps: false, tac: false,
};

const localToday = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };

type Errors = Partial<Record<keyof CreateUserInput, string>>;

interface Props { open: boolean; onClose: () => void; onCreate: (input: CreateUserInput) => void }

/**
 * Onboard one user (UC-AGA-09), with the fields the client listed: last name, first name, middle name, sex, birthday, email, number, designation,
 * employer, region, province, municipality, facility, DPS and TAC. UCDFD v10.7 has the person set their own password from the activation link,
 * so the client's password and confirm-password fields are not asked here. DPS is shown as the Data Privacy Statement and TAC as the Terms and Conditions: assumed, to confirm.
 * A Super Admin can pick any facility; a Facility Admin can only add people to their own facility.
 */
export function CreateUserDialog({ open, onClose, onCreate }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Onboard a user" size="wide">
      {open ? <CreateUserForm onClose={onClose} onCreate={onCreate} /> : null}
    </Dialog>
  );
}

function CreateUserForm({ onClose, onCreate }: Omit<Props, 'open'>) {
  const can = useCan();
  const { users } = useStore();
  const mine = FACILITIES.find((f) => f.id === can.myFacilityId);
  const locked = !can.central && mine !== undefined;
  const [v, setV] = useState<CreateUserInput>(locked && mine
    ? { ...EMPTY, region: mine.region, province: mine.province, municipality: mine.city, facilityId: mine.id }
    : EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const set = <K extends keyof CreateUserInput>(k: K, val: CreateUserInput[K]) => { setV((p) => ({ ...p, [k]: val })); setErrors((e) => ({ ...e, [k]: undefined })); };

  const existing = users.find((u) => u.email.toLowerCase() === v.email.trim().toLowerCase());
  const real = useMemo(() => FACILITIES.filter((f) => f.id !== 'f-central'), []);
  const uniq = (xs: string[]) => [...new Set(xs.filter((x) => x !== ''))].sort().map((x) => ({ value: x, label: x }));
  const regions = uniq(real.map((f) => f.region));
  const provinces = uniq(real.filter((f) => f.region === v.region).map((f) => f.province));
  const towns = uniq(real.filter((f) => f.region === v.region && f.province === v.province).map((f) => f.city));
  const facilities = real.filter((f) => f.region === v.region && f.province === v.province && f.city === v.municipality && f.active);
  const roles = ROLES.filter((r) => r.id !== 'supervisory' || can.central);

  const submit = () => {
    const next: Errors = {};
    const need: [keyof CreateUserInput, string][] = [
      ['lastName', 'Enter the last name.'], ['firstName', 'Enter the first name.'], ['suffix', 'Choose a suffix, or None.'], ['sex', 'Choose one.'],
      ['birthday', 'Pick the birthday from the calendar.'], ['email', 'Enter an email address.'], ['phone', 'Enter a phone number.'], ['designation', 'Choose the designation.'], ['employeeId', 'Enter the employee or personnel ID.'],
      ['employer', 'Enter the employer.'], ['region', 'Choose a region.'], ['province', 'Choose a province.'], ['municipality', 'Choose a municipality.'],
      ['facilityId', 'Choose a facility.'], ['roleId', 'Choose a role.'],
    ];
    for (const [k, msg] of need) if (String(v[k]).trim() === '') next[k] = msg;
    if (!next.phone) { const pp = phoneProblem(v.phone); if (pp !== '') next.phone = pp; }
    if (!next.birthday) { const bp = birthdayProblem(v.birthday); if (bp !== '') next.birthday = bp; }
    if (!next.email && !/^\S+@\S+\.\S+$/.test(v.email.trim())) next.email = 'Enter a complete email address.';
    else if (!next.email && existing && v.facilityId !== '' && hasAccessAt(existing, v.facilityId)) next.email = `${existing.name} already has access at this facility. Change it from their access page instead.`;
    if (!v.dps) next.dps = 'The person must accept the Data Privacy Statement.';
    if (!v.tac) next.tac = 'The person must accept the Terms and Conditions.';
    setErrors(next);
    if (Object.keys(next).length === 0) { onCreate(v); onClose(); }
  };

  return (
    <>
      <p className="wah-caption">All fields are required except middle name, preferred name and employment status. {locked && mine ? `You can add people to ${mine.name} only.` : 'Pick the place first, then the facility.'} The person gets a one-time activation link by email and sets their own password, so you do not enter one.</p>
      {existing && /^\S+@\S+\.\S+$/.test(v.email.trim()) ? (
        <Alert tone="info" title="This email already has a WAHrden account">
          {existing.name}'s account will be reused and given access at the facility you choose. No second account and no new activation link.
        </Alert>
      ) : null}
      <div className="wah-grid wah-grid--two">
        <TextInput label="Last name" requirement="required" value={v.lastName} error={errors.lastName} autoComplete="family-name" onChange={(x) => set('lastName', x)} />
        <TextInput label="First name" requirement="required" value={v.firstName} error={errors.firstName} autoComplete="given-name" onChange={(x) => set('firstName', x)} />
        <TextInput label="Middle name" requirement="optional" hint="Leave blank if the person has none." value={v.middleName} error={errors.middleName} autoComplete="additional-name" onChange={(x) => set('middleName', x)} />
        <Select label="Suffix" requirement="required" value={v.suffix} placeholder="Choose" options={SUFFIXES.map((x) => ({ value: x, label: x }))} onChange={(x) => set('suffix', x)} />
        <Select label="Sex" requirement="required" value={v.sex} placeholder="Choose" options={SEX_CHOICES.map((x) => ({ value: x, label: x }))} onChange={(x) => set('sex', x)} />
        <TextInput label="Birthday" requirement="required" type="date" min="1900-01-01" max={localToday()} value={v.birthday} error={errors.birthday} hint="Pick the date from the calendar." autoComplete="bday" onChange={(x) => set('birthday', x)} />
        <TextInput label="Personal email" requirement="required" type="email" hint="The activation link goes here, and it is how WAHrden knows this person." value={v.email} error={errors.email} autoComplete="email" onChange={(x) => set('email', x)} />
        <TextInput label="Phone number" requirement="required" type="tel" value={v.phone} error={errors.phone} hint="Mobile like 0917 123 4567 or +63 917 123 4567, or a landline like (02) 8123 4567." autoComplete="tel" onChange={(x) => set('phone', x)} />
        <Select label="Designation" requirement="required" value={v.designation} error={errors.designation} placeholder="Choose a designation" options={DESIGNATIONS.map((x) => ({ value: x, label: x }))} onChange={(x) => set('designation', x)} />
        <TextInput label="Employer" requirement="required" value={v.employer} error={errors.employer} onChange={(x) => set('employer', x)} />
        <TextInput label="Employee or personnel ID" requirement="required" value={v.employeeId} error={errors.employeeId} onChange={(x) => set('employeeId', x)} />
        <TextInput label="Preferred name" requirement="optional" value={v.preferredName} onChange={(x) => set('preferredName', x)} />
        <TextInput label="Employment status" requirement="optional" value={v.employmentStatus} hint="The client has not given the list of statuses yet." onChange={(x) => set('employmentStatus', x)} />
        <Select label="Role" requirement="required" value={v.roleId} placeholder="Choose a role" options={roles.map((r) => ({ value: r.id, label: r.name }))} onChange={(x) => set('roleId', x)} />
        <Select label="Region" requirement="required" value={v.region} placeholder="Choose a region" options={regions}
          onChange={(x) => setV((p) => ({ ...p, region: x, province: '', municipality: '', facilityId: '' }))} />
        <Select label="Province" requirement="required" value={v.province} placeholder={v.region ? 'Choose a province' : 'Choose a region first'} options={provinces}
          onChange={(x) => setV((p) => ({ ...p, province: x, municipality: '', facilityId: '' }))} />
        <Select label="Municipality" requirement="required" value={v.municipality} placeholder={v.province ? 'Choose a municipality' : 'Choose a province first'} options={towns}
          onChange={(x) => setV((p) => ({ ...p, municipality: x, facilityId: '' }))} />
        <Select label="Facility" requirement="required" value={v.facilityId} placeholder={v.municipality ? 'Choose a facility' : 'Choose a municipality first'}
          options={facilities.map((f) => ({ value: f.id, label: f.name }))} onChange={(x) => set('facilityId', x)} />
      </div>
      {errors.facilityId || errors.region || errors.province || errors.municipality || errors.suffix || errors.sex || errors.roleId ? (
        <p className="wah-caption" role="alert">Choose a value for: {[errors.suffix && 'suffix', errors.sex && 'sex', errors.roleId && 'role', errors.region && 'region', errors.province && 'province', errors.municipality && 'municipality', errors.facilityId && 'facility'].filter(Boolean).join(', ')}.</p>
      ) : null}
      <Checkbox label="DPS: the person accepts the Data Privacy Statement" checked={v.dps} onChange={(x) => set('dps', x)} />
      {errors.dps ? <p className="wah-caption" role="alert">{errors.dps}</p> : null}
      <Checkbox label="TAC: the person accepts the Terms and Conditions" checked={v.tac} onChange={(x) => set('tac', x)} />
      {errors.tac ? <p className="wah-caption" role="alert">{errors.tac}</p> : null}
      {v.facilityId ? <p className="wah-caption">{existing ? `Access at ${facilityName(v.facilityId)} will be added to the existing account and recorded in the audit log.` : `The account will start as Pending Activation at ${facilityName(v.facilityId)} and be recorded in the audit log.`}</p> : null}
      <div className="wah-dialog__actions">
        <Button variant="primary" onClick={submit}>Onboard user</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </>
  );
}
