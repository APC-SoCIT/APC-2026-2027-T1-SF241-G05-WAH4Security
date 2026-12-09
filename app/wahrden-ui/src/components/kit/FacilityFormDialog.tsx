import { useState } from 'react';
import { FACILITIES, FACILITY_TYPES, GROUPS, MODULE_LIST, TYPE_MODULES, groupName } from '../../lib/data';
import { apiEnabled, createFacilityApi, describeWriteError, updateFacilityApi } from '../../lib/api';
import { facilityBody } from '../../lib/apiMap';
import { reloadDirectory } from '../../lib/apiSession';
import { municipalityOptions, provinceOptions, regionOptions } from '../../lib/places';
import { FACILITY_FIELDS, useStore } from '../../lib/store';
import type { Facility, FacilityType, GroupId } from '../../lib/types';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../../lib/icons';
import { Alert } from '../ui/Feedback';
import { Checkbox, Select, TextInput } from '../ui/Form';
import { FactList } from '../ui/Surface';

type Step = 'form' | 'review' | 'done';
type Errors = Partial<Record<keyof Draft | 'documents', string>>;

interface Draft {
  name: string; type: FacilityType | ''; group: GroupId | ''; dohCode: string; philhealthAccreditation: string;
  street: string; barangay: string; region: string; province: string; city: string; postalCode: string;
  phone: string; email: string; contactPerson: string;
  cipherkey: boolean; moa: boolean; moaAnnexes: boolean; nda: boolean;
}

const BLANK: Draft = {
  name: '', type: '', group: '', dohCode: '', philhealthAccreditation: '', street: '', barangay: '', region: '', province: '', city: '', postalCode: '',
  phone: '', email: '', contactPerson: '', cipherkey: false, moa: false, moaAnnexes: false, nda: false,
};

const fromFacility = (f: Facility): Draft => ({
  name: f.name, type: f.type === 'Client head office' ? '' : f.type, group: f.group, dohCode: f.dohCode, philhealthAccreditation: f.philhealthAccreditation,
  street: f.street, barangay: f.barangay, region: f.region, province: f.province, city: f.city, postalCode: f.postalCode,
  phone: f.phone, email: f.email, contactPerson: f.contactPerson, ...f.documents,
});

const moduleNames = (type: FacilityType) => TYPE_MODULES[type].map((id) => MODULE_LIST.find((m) => m.id === id)?.name ?? id);
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

interface Props {
  open: boolean;
  onClose: () => void;
  /** Leave out to onboard a new facility (UC-FMG-01); pass a facility to update it (UC-FMG-02). */
  facility?: Facility | null;
  onSaved: (facility: Facility, mode: 'created' | 'updated') => void;
}

/**
 * Onboard a healthcare facility (UC-FMG-01) or update its information (UC-FMG-02), as the Super Admin.
 * Flow: fill the form, check it, review, confirm. Cancelling at the review changes nothing. A duplicate DOH code or the same name in the same
 * municipality is refused. The facility type and system are fixed once registered, because the type decides which modules it gets.
 * Initial modules are the ones the client's facility-type rule gives; the prototype has no separate per-facility module list, so the form shows them
 * for review rather than offering a different set (that is UC-FMG-03's job).
 */
export function FacilityFormDialog({ open, onClose, facility, onSaved }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={facility ? 'Update facility information' : 'Onboard a facility'} size="wide">
      {open ? <FacilityForm key={facility?.id ?? 'new'} onClose={onClose} facility={facility ?? null} onSaved={onSaved} /> : null}
    </Dialog>
  );
}

function FacilityForm({ onClose, facility, onSaved }: { onClose: () => void; facility: Facility | null; onSaved: Props['onSaved'] }) {
  const { dispatch } = useStore();
  const editing = facility !== null;
  const [step, setStep] = useState<Step>('form');
  const [d, setD] = useState<Draft>(facility ? fromFacility(facility) : BLANK);
  const [errors, setErrors] = useState<Errors>({});
  const [saved, setSaved] = useState<Facility | null>(null);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setD((p) => ({ ...p, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };

  const setDoc = (k: 'cipherkey' | 'moa' | 'moaAnnexes' | 'nda', v: boolean) => { set(k, v); setErrors((e) => ({ ...e, documents: undefined })); };

  const validate = (): Errors => {
    const next: Errors = {};
    const need: [keyof Draft, string][] = [
      ['name', 'Enter the facility name.'], ['type', 'Choose the facility type.'], ['group', 'Choose the system.'], ['dohCode', 'Enter the DOH facility code.'],
      ['street', 'Enter the street.'], ['barangay', 'Enter the barangay.'], ['region', 'Choose the region.'], ['province', 'Choose the province.'],
      ['city', 'Choose the municipality.'], ['postalCode', 'Enter the postal code.'], ['phone', 'Enter a phone number.'], ['email', 'Enter an email address.'],
      ['contactPerson', 'Enter the contact person.'], ['philhealthAccreditation', 'Enter the PhilHealth accreditation.'],
    ];
    for (const [k, msg] of need) if (String(d[k]).trim() === '') next[k] = msg;
    if (!next.email && !/^\S+@\S+\.\S+$/.test(d.email.trim())) next.email = 'Enter a complete email address.';
    // Client data fields: DOH code, PhilHealth accreditation, Cipherkey, MOA, MOA annexes and the NDA are all required for every facility.
    const missing = ([['cipherkey', 'PhilHealth Cipherkey'], ['moa', 'MOA'], ['moaAnnexes', 'MOA annexes'], ['nda', 'NDA']] as const).filter(([k]) => !d[k]).map(([, n]) => n);
    if (missing.length > 0) next.documents = `All four documents are required. Still missing: ${missing.join(', ')}.`;
    const others = FACILITIES.filter((f) => f.id !== facility?.id && f.id !== 'f-central');
    if (!next.dohCode && others.some((f) => norm(f.dohCode) === norm(d.dohCode))) next.dohCode = 'Another facility already has this DOH code.';
    if (!next.name && !next.city && others.some((f) => norm(f.name) === norm(d.name) && norm(f.city) === norm(d.city))) next.name = 'A facility with this name already exists in this municipality.';
    return next;
  };

  const goReview = () => { const e = validate(); setErrors(e); if (Object.keys(e).length === 0) setStep('review'); };

  const build = (): Facility => ({
    id: facility?.id ?? `f-${norm(d.name).replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`,
    name: d.name.trim(), group: d.group as GroupId, type: d.type as FacilityType, street: d.street.trim(), region: d.region.trim(), province: d.province.trim(),
    city: d.city.trim(), barangay: d.barangay.trim(), postalCode: d.postalCode.trim(), phone: d.phone.trim(), email: d.email.trim(), contactPerson: d.contactPerson.trim(),
    admins: facility?.admins ?? [], dohCode: d.dohCode.trim(), philhealthAccreditation: d.philhealthAccreditation.trim(),
    documents: { cipherkey: d.cipherkey, moa: d.moa, moaAnnexes: d.moaAnnexes, nda: d.nda }, active: facility?.active ?? true,
  });

  const confirm = async () => {
    const f = build();
    if (apiEnabled) {
      // With the server connected the change is saved there first, then the lists are read again.
      setBusy(true); setServerError('');
      try {
        let saved = f;
        if (editing) await updateFacilityApi(f.id, facilityBody(f, 'update'));
        else { const r = await createFacilityApi(facilityBody(f, 'create')); saved = { ...f, id: r.facilityId }; }
        dispatch({ type: 'loadUsers', users: await reloadDirectory() });
        setSaved(saved); setStep('done');
        onSaved(saved, editing ? 'updated' : 'created');
      } catch (e) {
        setServerError(describeWriteError(e));
      }
      setBusy(false);
      return;
    }
    dispatch({ type: editing ? 'updateFacility' : 'createFacility', facility: f });
    setSaved(f); setStep('done');
    onSaved(f, editing ? 'updated' : 'created');
  };

  const changes = facility
    ? FACILITY_FIELDS.filter(([k]) => JSON.stringify(facility[k]) !== JSON.stringify(build()[k])).map(([, label]) => label)
    : [];

  if (step === 'done' && saved) {
    return (
      <>
        <Alert tone="success" title={editing ? 'Facility updated' : 'Facility registered'}>
          {saved.name} {editing ? 'was updated' : 'is now registered'}. It is in the audit log.
        </Alert>
        {!editing && saved.type !== 'Client head office' ? <p>Modules available from the start: {moduleNames(saved.type).join(', ')}.</p> : null}
        {!editing ? <p className="wah-caption">Add its first people with Onboard user on the Users page. Facility administrators are assigned from there too.</p> : null}
        <div className="wah-dialog__actions"><Button variant="primary" onClick={onClose}>Done</Button></div>
      </>
    );
  }

  if (step === 'review') {
    return (
      <>
        <p className="wah-caption">Step 2 of 2: review</p>
        {serverError ? <Alert tone="danger" title="Not saved">{serverError}</Alert> : null}
        {editing && changes.length === 0 ? <Alert tone="info" title="Nothing has changed">You have not changed any information, so there is nothing to save.</Alert> : null}
        {editing && changes.length > 0 ? <p>You are about to change: <strong>{changes.join(', ')}</strong>.</p> : null}
        <FactList facts={[
            ['Name', d.name], ['Type', d.type], ['System', groupName(d.group as GroupId)], ['DOH facility code', d.dohCode], ['PhilHealth accreditation', d.philhealthAccreditation || 'None given'],
            ['Address', `${d.street}, ${d.barangay}`], ['Region', d.region], ['Province', d.province], ['Municipality', d.city], ['Postal code', d.postalCode],
            ['Phone', d.phone], ['Email', d.email], ['Contact person', d.contactPerson],
            ['Documents received', [d.cipherkey && 'Cipherkey', d.moa && 'MOA', d.moaAnnexes && 'MOA annexes', d.nda && 'NDA'].filter(Boolean).join(', ') || 'None yet'],
            ...(!editing && d.type !== '' ? [['Modules from the start', moduleNames(d.type).join(', ')]] : []),
          ].map(([label, value]) => ({ label, value }))} />
        <div className="wah-dialog__actions">
          <Button variant="primary" onClick={() => { void confirm(); }} disabled={busy || (editing && changes.length === 0)}>{busy ? 'Saving...' : editing ? 'Save changes' : 'Register facility'}</Button>
          <Button disabled={busy} onClick={() => setStep('form')}>Back and edit</Button>
          <Button disabled={busy} onClick={onClose}>Cancel</Button>
        </div>
      </>
    );
  }

  const T = (label: string, k: keyof Draft, extra: { hint?: string; type?: 'email' | 'text'; required?: boolean } = {}) => (
    <TextInput label={label} requirement={extra.required === false ? 'optional' : 'required'} value={String(d[k])} error={errors[k]} hint={extra.hint}
      type={extra.type} onChange={(v) => set(k, v as never)} />
  );

  return (
    <>
      <p className="wah-caption">Step 1 of 2: facility information. {editing ? 'The type and system cannot change here, because the type decides which modules the facility gets.' : 'The facility starts with the modules its type gets.'}</p>
      {Object.keys(errors).length > 0 ? <Alert tone="danger" title="Fix these before reviewing">Each problem is marked on its field below.</Alert> : null}
      <div className="wah-grid wah-grid--two">
        {T('Facility name', 'name')}
        {editing
          ? <TextInput label="Facility type" value={d.type} disabled onChange={() => undefined} />
          : <Select label="Facility type" requirement="required" value={d.type} placeholder="Choose a type" options={FACILITY_TYPES.map((t) => ({ value: t, label: t }))} onChange={(v) => set('type', v as FacilityType)} />}
        {editing
          ? <TextInput label="System" value={groupName(d.group as GroupId)} disabled onChange={() => undefined} />
          : <Select label="System" requirement="required" value={d.group} placeholder="Choose a system" options={GROUPS.map((g) => ({ value: g.id, label: `${g.system} (${g.name})` }))} onChange={(v) => set('group', v as GroupId)} />}
        {T('DOH facility code', 'dohCode')}
        <TextInput label="PhilHealth accreditation" requirement="required" value={d.philhealthAccreditation}
          error={errors.philhealthAccreditation} hint="YAKAP participation depends on PhilHealth's accreditation." onChange={(v) => set('philhealthAccreditation', v)} />
        {T('Street', 'street')}
        {T('Barangay', 'barangay')}
        <Select label="Region" requirement="required" value={d.region} placeholder="Choose a region" error={errors.region}
          options={regionOptions(d.region)} onChange={(v) => { set('region', v); set('province', ''); set('city', ''); }} />
        <Select label="Province" requirement="required" value={d.province} placeholder="Choose a province" error={errors.province}
          hint={d.region === '' ? 'Choose the region first.' : undefined} disabled={d.region === ''}
          options={provinceOptions(d.region, d.province)} onChange={(v) => { set('province', v); set('city', ''); }} />
        <Select label="Municipality" requirement="required" value={d.city} placeholder="Choose a municipality" error={errors.city}
          hint={d.province === '' ? 'Choose the province first.' : undefined} disabled={d.province === ''}
          options={municipalityOptions(d.region, d.province, d.city)} onChange={(v) => set('city', v)} />
        {T('Postal code', 'postalCode')}
        {T('Phone', 'phone')}
        {T('Email', 'email', { type: 'email' })}
        {T('Contact person', 'contactPerson')}
      </div>
      <fieldset className="wah-choice-group">
        <legend>Documents received (all required)</legend>
        <Checkbox label="PhilHealth Cipherkey" checked={d.cipherkey} onChange={(v) => setDoc('cipherkey', v)} />
        <Checkbox label="Memorandum of Agreement (MOA)" checked={d.moa} onChange={(v) => setDoc('moa', v)} />
        <Checkbox label="MOA annexes" checked={d.moaAnnexes} onChange={(v) => setDoc('moaAnnexes', v)} />
        <Checkbox label="User non-disclosure agreement (NDA)" checked={d.nda} onChange={(v) => setDoc('nda', v)} />
        {errors.documents ? <p className="wah-field__error" role="alert"><Icon name="warning" small />{errors.documents}</p> : null}
      </fieldset>
      {!editing && d.type !== '' ? <p className="wah-caption">Modules from the start: {moduleNames(d.type).join(', ')}.</p> : null}
      <div className="wah-dialog__actions">
        <Button variant="primary" onClick={goReview}>Review</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </>
  );
}
