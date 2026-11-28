// DEMO DATA ONLY. Names, facilities and counts are invented for the prototype (some facility names are the samples
// used in the WAH Batch 2 guidelines). Replace with the WAH4Security API when it exists.
import type {
  AuditEvent, ChangeRequest, Facility, Group, GroupId, ModuleEntry, PermissionGroup, Role,
  SessionEntry, Transaction, UserAccount,
} from './types';

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const ago = (ms: number): string => new Date(NOW - ms).toISOString();
export const fromNow = (ms: number): string => new Date(NOW + ms).toISOString();

export const GROUPS: Group[] = [
  { id: 'wah4c', name: 'WAH4Clinic', system: 'WAHgyu', summary: 'Rural health units and clinics', mark: 'WC' },
  { id: 'wah4h', name: 'WAH4Hospital', system: 'WAHter', summary: 'Wards, admissions and inpatient care', mark: 'WH' },
  { id: 'wah4pce', name: 'WAH4PCE', system: 'WAH4Interoperability', summary: 'Data exchange between WAH systems', mark: 'WP' },
];

export const FACILITIES: Facility[] = [
  { id: 'f-sanvicente', name: 'San Vicente Rural Health Unit', group: 'wah4c' },
  { id: 'f-tarlac', name: 'Tarlac RHU', group: 'wah4c' },
  { id: 'f-stamaria-rhu', name: 'Sta. Maria RHU', group: 'wah4c' },
  { id: 'f-riverside-clinic', name: 'Riverside Clinic', group: 'wah4c' },
  { id: 'f-riverside-hospital', name: 'Riverside General Hospital', group: 'wah4h' },
  { id: 'f-stamaria-hospital', name: 'Sta. Maria District Hospital', group: 'wah4h' },
  { id: 'f-pce-hub', name: 'WAH4PCE Exchange Hub', group: 'wah4pce' },
];

export const ROLES: Role[] = [
  { id: 'super-admin', name: 'Super administrator', summary: 'Manages every WAH group, role and module.', groups: ['wah4c', 'wah4h', 'wah4pce'] },
  { id: 'group-admin', name: 'Group administrator', summary: 'Manages users and modules for one WAH group.', groups: ['wah4c', 'wah4h', 'wah4pce'] },
  { id: 'facility-admin', name: 'Facility administrator', summary: 'Manages staff access at one facility.', groups: ['wah4c', 'wah4h'] },
  { id: 'physician', name: 'Physician', summary: 'Sees patients, orders tests and prescribes.', groups: ['wah4c', 'wah4h'] },
  { id: 'nurse', name: 'Nurse', summary: 'Records vitals and supports care.', groups: ['wah4c', 'wah4h'] },
  { id: 'charge-nurse', name: 'Charge nurse', summary: 'Leads a ward and approves staff requests.', groups: ['wah4h'] },
  { id: 'midwife', name: 'Midwife', summary: 'Registers patients and records maternal care.', groups: ['wah4c'] },
  { id: 'pharmacist', name: 'Pharmacist', summary: 'Dispenses medicines and manages stock.', groups: ['wah4c', 'wah4h'] },
  { id: 'front-desk', name: 'Front desk', summary: 'Registers patients and books appointments.', groups: ['wah4c', 'wah4h'] },
  { id: 'auditor', name: 'Security auditor', summary: 'Reads the audit log. Cannot change access.', groups: ['wah4c', 'wah4h', 'wah4pce'] },
  { id: 'interop-operator', name: 'Interoperability operator', summary: 'Reviews and retries data transfers.', groups: ['wah4pce'] },
];

export const USERS: UserAccount[] = [
  { id: 'u1', name: 'Dr. Elena Santos', email: 'elena.santos@wah.example', emailVerified: true, roleId: 'physician', facilityId: 'f-sanvicente', group: 'wah4c', status: 'active', lastActive: ago(25 * MIN) },
  { id: 'u2', name: 'Dr. Marco Lim', email: 'marco.lim@wah.example', emailVerified: true, roleId: 'nurse', facilityId: 'f-riverside-clinic', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR) },
  { id: 'u3', name: 'Ana Reyes', email: 'ana.reyes@wah.example', emailVerified: true, roleId: 'midwife', facilityId: 'f-tarlac', group: 'wah4c', status: 'active', lastActive: ago(1 * DAY) },
  { id: 'u4', name: 'Ramon Cruz', email: 'ramon.cruz@wah.example', emailVerified: true, roleId: 'pharmacist', facilityId: 'f-stamaria-rhu', group: 'wah4c', status: 'active', lastActive: ago(2 * HOUR) },
  { id: 'u5', name: 'Joy dela Peña', email: 'joy.delapena@wah.example', emailVerified: false, roleId: 'front-desk', facilityId: 'f-sanvicente', group: 'wah4c', status: 'pending', lastActive: ago(4 * DAY) },
  { id: 'u6', name: 'Lara Mendoza', email: 'lara.mendoza@wah.example', emailVerified: true, roleId: 'super-admin', facilityId: 'f-pce-hub', group: 'wah4pce', status: 'active', lastActive: ago(2 * MIN) },
  { id: 'u7', name: 'Dr. Patricia Gomez', email: 'patricia.gomez@wah.example', emailVerified: true, roleId: 'physician', facilityId: 'f-riverside-hospital', group: 'wah4h', status: 'active', lastActive: ago(50 * MIN) },
  { id: 'u8', name: 'Marco Villanueva', email: 'marco.villanueva@wah.example', emailVerified: true, roleId: 'charge-nurse', facilityId: 'f-riverside-hospital', group: 'wah4h', status: 'active', lastActive: ago(6 * HOUR) },
  { id: 'u9', name: 'Ben Aquino', email: 'ben.aquino@wah.example', emailVerified: true, roleId: 'interop-operator', facilityId: 'f-pce-hub', group: 'wah4pce', status: 'active', lastActive: ago(10 * MIN) },
  { id: 'u10', name: 'Carlo Bautista', email: 'carlo.bautista@wah.example', emailVerified: true, roleId: 'nurse', facilityId: 'f-stamaria-hospital', group: 'wah4h', status: 'suspended', lastActive: ago(21 * DAY) },
  { id: 'u11', name: 'Ines Navarro', email: 'ines.navarro@wah.example', emailVerified: true, roleId: 'auditor', facilityId: 'f-pce-hub', group: 'wah4pce', status: 'active', lastActive: ago(1 * DAY) },
  { id: 'u12', name: 'Tomas Rivera', email: 'tomas.rivera@wah.example', emailVerified: false, roleId: 'facility-admin', facilityId: 'f-tarlac', group: 'wah4c', status: 'pending', lastActive: ago(6 * DAY) },
];

export const MODULES: ModuleEntry[] = [
  { id: 'm-patients', group: 'wah4c', name: 'Patients and households', summary: 'Registration, patient charts and household records.', state: 'on', facilities: 4, owner: 'WAHgyu' },
  { id: 'm-visits', group: 'wah4c', name: 'Visits and consultations', summary: 'Visit notes, vitals, diagnosis and prescriptions.', state: 'on', facilities: 4, owner: 'WAHgyu' },
  { id: 'm-pharmacy', group: 'wah4c', name: 'Medication dispensing', summary: 'Prescriptions to dispense, stock lots and removals.', state: 'on', facilities: 3, owner: 'WAHgyu' },
  { id: 'm-philhealth', group: 'wah4c', name: 'PhilHealth services', summary: 'E-claims, validation and submission to PhilHealth.', state: 'not-on', facilities: 0, owner: 'WAHgyu' },
  { id: 'm-dental', group: 'wah4c', name: 'Dental', summary: 'Dental visits, odontogram and procedures.', state: 'requested', facilities: 0, owner: 'WAHgyu' },
  { id: 'm-ward', group: 'wah4h', name: 'Ward board', summary: 'Beds, occupancy and one-tap admission.', state: 'on', facilities: 2, owner: 'WAHter' },
  { id: 'm-admissions', group: 'wah4h', name: 'Admissions and discharge', summary: 'Admit, transfer and discharge inpatients.', state: 'on', facilities: 2, owner: 'WAHter' },
  { id: 'm-ews', group: 'wah4h', name: 'Early-warning scoring', summary: 'Vitals entry with a low, medium or high warning score.', state: 'on', facilities: 1, owner: 'WAHter' },
  { id: 'm-billing', group: 'wah4h', name: 'Inpatient billing', summary: 'Charge lines with amounts and payment status.', state: 'not-on', facilities: 0, owner: 'WAHter' },
  { id: 'm-transactions', group: 'wah4pce', name: 'Transaction log', summary: 'Every data transfer between WAH systems, with status.', state: 'on', facilities: 7, owner: 'WAH4PCE' },
  { id: 'm-sharing', group: 'wah4pce', name: 'Data-sharing approvals', summary: 'Requests for patient data, approved by the data owner.', state: 'on', facilities: 7, owner: 'WAH4PCE' },
  { id: 'm-quarantine', group: 'wah4pce', name: 'Quarantine review', summary: 'Inspect and release transfers held for checking.', state: 'not-on', facilities: 0, owner: 'WAH4PCE' },
];

export const REQUESTS: ChangeRequest[] = [
  { id: 'r1', kind: 'role', title: 'Access change request', subject: 'Dr. Marco Lim at Riverside Clinic', detail: 'Role changes from Nurse to Charge nurse.', group: 'wah4c', facility: 'Riverside Clinic', requestedAt: ago(5 * DAY + 2 * HOUR), dueAt: ago(3 * DAY), status: 'pending', userId: 'u2', newRoleId: 'charge-nurse' },
  { id: 'r2', kind: 'onboarding', title: 'New staff account', subject: 'Joy dela Peña at San Vicente Rural Health Unit', detail: 'Front desk account. Email not verified yet.', group: 'wah4c', facility: 'San Vicente Rural Health Unit', requestedAt: ago(4 * DAY), dueAt: ago(1 * DAY), status: 'pending', userId: 'u5' },
  { id: 'r3', kind: 'module', title: 'Turn on a module', subject: 'Dental for WAH4Clinic', detail: 'The clinic network asked for Dental. Provinces must be accredited first.', group: 'wah4c', facility: 'WAH4Clinic', requestedAt: ago(1 * DAY), dueAt: fromNow(2 * DAY), status: 'pending', moduleId: 'm-dental' },
  { id: 'r4', kind: 'data-sharing', title: 'Request for patient data', subject: 'Sta. Maria District Hospital asks Sta. Maria RHU', detail: 'Referral summary for one patient. Needs the data owner to approve.', group: 'wah4pce', facility: 'Sta. Maria RHU', requestedAt: ago(3 * HOUR), dueAt: fromNow(1 * DAY), status: 'pending', consentSigned: true, approver: 'Sta. Maria RHU records officer' },
  { id: 'r5', kind: 'onboarding', title: 'New staff account', subject: 'Tomas Rivera at Tarlac RHU', detail: 'Facility administrator account. Email not verified yet.', group: 'wah4c', facility: 'Tarlac RHU', requestedAt: ago(6 * DAY), dueAt: ago(4 * DAY), status: 'pending', userId: 'u12' },
  { id: 'r6', kind: 'data-sharing', title: 'Request for patient data', subject: 'Riverside General Hospital asks Tarlac RHU', detail: 'Lab results for one patient. Consent form is not signed.', group: 'wah4pce', facility: 'Tarlac RHU', requestedAt: ago(5 * HOUR), dueAt: fromNow(1 * DAY), status: 'pending', consentSigned: false, approver: 'Tarlac RHU records officer' },
  { id: 'r7', kind: 'role', title: 'Access change request', subject: 'Ramon Cruz at Sta. Maria RHU', detail: 'Role changed from Front desk to Pharmacist.', group: 'wah4c', facility: 'Sta. Maria RHU', requestedAt: ago(9 * DAY), dueAt: ago(7 * DAY), status: 'approved', decidedAt: ago(8 * DAY), decidedBy: 'Lara Mendoza' },
];

export const SESSIONS: SessionEntry[] = [
  { id: 's1', device: 'Chrome on Windows', person: 'Dr. Elena Santos', facility: 'San Vicente Rural Health Unit', group: 'wah4c', signedInAt: ago(6 * HOUR), lastActiveAt: ago(25 * MIN), status: 'active' },
  { id: 's2', device: 'Safari on iPhone', person: 'Ana Reyes', facility: 'Tarlac RHU', group: 'wah4c', signedInAt: ago(2 * HOUR), lastActiveAt: ago(40 * MIN), status: 'active' },
  { id: 's3', device: 'Edge on Windows (shared laptop)', person: 'Marco Villanueva', facility: 'Riverside General Hospital', group: 'wah4h', signedInAt: ago(9 * HOUR), lastActiveAt: ago(6 * HOUR), status: 'active' },
  { id: 's4', device: 'Chrome on macOS', person: 'Ben Aquino', facility: 'WAH4PCE Exchange Hub', group: 'wah4pce', signedInAt: ago(3 * HOUR), lastActiveAt: ago(10 * MIN), status: 'active' },
  { id: 's5', device: 'Firefox on Linux', person: 'Dr. Patricia Gomez', facility: 'Riverside General Hospital', group: 'wah4h', signedInAt: ago(5 * HOUR), lastActiveAt: ago(50 * MIN), status: 'active' },
];

export const AUDIT: AuditEvent[] = [
  { id: 'a1', action: 'Opened a patient record', person: 'Dr. Elena Santos', facility: 'San Vicente Rural Health Unit', group: 'wah4c', at: ago(25 * MIN), result: 'authorized' },
  { id: 'a2', action: 'Tried to open a billing report', person: 'Nurse account (Carlo Bautista)', facility: 'Sta. Maria District Hospital', group: 'wah4h', at: ago(1 * HOUR), result: 'denied', detail: 'The Nurse role does not include billing reports.' },
  { id: 'a3', action: 'Approved an access change', person: 'Lara Mendoza', facility: 'Sta. Maria RHU', group: 'wah4c', at: ago(8 * DAY), result: 'authorized', detail: 'Ramon Cruz: Front desk to Pharmacist.' },
  { id: 'a4', action: 'Sent a referral summary', person: 'Dr. Patricia Gomez', facility: 'Riverside General Hospital', group: 'wah4h', at: ago(2 * HOUR), result: 'authorized' },
  { id: 'a5', action: 'Tried to read another facility record', person: 'Joy dela Peña', facility: 'San Vicente Rural Health Unit', group: 'wah4c', at: ago(4 * HOUR), result: 'denied', detail: 'Her account is waiting for approval.' },
  { id: 'a6', action: 'Retried a failed data transfer', person: 'Ben Aquino', facility: 'WAH4PCE Exchange Hub', group: 'wah4pce', at: ago(15 * MIN), result: 'authorized' },
];

export const TRANSACTIONS: Transaction[] = [
  { id: 'TX-20418', direction: 'WAH4Hospital to WAH4Clinic', formats: 'FHIR to WAH4Clinic profile', at: ago(8 * MIN), status: 'success' },
  { id: 'TX-20417', direction: 'WAH4Clinic to WAH4PCE', formats: 'WAH4Clinic profile to FHIR', at: ago(32 * MIN), status: 'pending' },
  { id: 'TX-20415', direction: 'WAH4Clinic to WAH4Hospital', formats: 'Referral summary', at: ago(2 * HOUR), status: 'quarantined' },
  { id: 'TX-20409', direction: 'WAH4Hospital to WAH4PCE', formats: 'Lab results', at: ago(5 * HOUR), status: 'failed' },
];

export const PERMISSION_GROUPS: PermissionGroup[] = [
  { id: 'patients', name: 'Patients and households', group: 'wah4c', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Change' }, { id: 'approve', label: 'Approve' }] },
  { id: 'visits', name: 'Visits and consultations', group: 'wah4c', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Change' }, { id: 'approve', label: 'Sign off' }] },
  { id: 'pharmacy', name: 'Medication dispensing', group: 'wah4c', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Dispense' }, { id: 'approve', label: 'Adjust stock' }] },
  { id: 'ward', name: 'Ward board', group: 'wah4h', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Admit' }, { id: 'approve', label: 'Transfer' }] },
  { id: 'vitals', name: 'Early-warning scoring', group: 'wah4h', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Enter vitals' }, { id: 'approve', label: 'Confirm' }] },
  { id: 'transactions', name: 'Transaction log', group: 'wah4pce', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Retry' }, { id: 'approve', label: 'Release' }] },
  { id: 'sharing', name: 'Data-sharing approvals', group: 'wah4pce', actions: [{ id: 'view', label: 'View' }, { id: 'change', label: 'Request' }, { id: 'approve', label: 'Approve' }] },
];

const all = (...ids: string[]): string[] => ids.flatMap((id) => [`${id}:view`, `${id}:change`, `${id}:approve`]);

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  'super-admin': all('patients', 'visits', 'pharmacy', 'ward', 'vitals', 'transactions', 'sharing'),
  'group-admin': [...all('patients', 'visits', 'pharmacy'), 'ward:view', 'transactions:view', 'sharing:view'],
  'facility-admin': ['patients:view', 'patients:change', 'visits:view', 'pharmacy:view', 'ward:view', 'vitals:view'],
  physician: ['patients:view', 'patients:change', 'visits:view', 'visits:change', 'visits:approve', 'pharmacy:view', 'ward:view', 'ward:change', 'vitals:view'],
  nurse: ['patients:view', 'visits:view', 'visits:change', 'ward:view', 'vitals:view', 'vitals:change'],
  'charge-nurse': ['patients:view', 'visits:view', 'visits:change', 'ward:view', 'ward:change', 'ward:approve', 'vitals:view', 'vitals:change', 'vitals:approve'],
  midwife: ['patients:view', 'patients:change', 'visits:view', 'visits:change'],
  pharmacist: ['patients:view', 'pharmacy:view', 'pharmacy:change', 'pharmacy:approve'],
  'front-desk': ['patients:view', 'patients:change', 'visits:view'],
  auditor: ['patients:view', 'visits:view', 'pharmacy:view', 'ward:view', 'vitals:view', 'transactions:view', 'sharing:view'],
  'interop-operator': ['transactions:view', 'transactions:change', 'sharing:view'],
};

export function groupName(id: GroupId): string {
  return GROUPS.find((g) => g.id === id)?.name ?? id;
}
export function facilityName(id: string): string {
  return FACILITIES.find((f) => f.id === id)?.name ?? id;
}
export function roleName(id: string): string {
  return ROLES.find((r) => r.id === id)?.name ?? id;
}
