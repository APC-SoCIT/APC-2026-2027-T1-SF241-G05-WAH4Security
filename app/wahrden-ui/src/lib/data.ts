// DEMO DATA ONLY. Names, facilities and counts are invented for the prototype (some facility names are the samples
// used in the WAH Batch 2 guidelines). Replace with the WAH4Security API when it exists.
import type {
  AuditEvent, ChangeRequest, Facility, Group, GroupId, ModuleEntry, PermissionGroup, Role,
  SessionEntry, UserAccount,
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
  { id: 'wah4pce', name: 'WAH4PCE', system: 'External Interoperability Service', summary: 'Data exchange between WAH systems', mark: 'WP' },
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
  { id: 'central-admin', name: 'WAH Central Administrator', scope: 'central', summary: 'Governs identities, roles, facilities and modules across every WAH group.', groups: ['wah4c', 'wah4h', 'wah4pce'] },
  { id: 'security-auditor', name: 'Security auditor', scope: 'central', summary: 'Reads operational and security information. Cannot change access.', groups: ['wah4c', 'wah4h', 'wah4pce'] },
  { id: 'facility-admin', name: 'Facility administrator', scope: 'facility', summary: 'Requests onboarding, access changes and module changes for one facility.', groups: ['wah4c', 'wah4h'] },
  { id: 'physician', name: 'Physician', scope: 'service', summary: 'Sees patients, orders tests and prescribes.', groups: ['wah4c', 'wah4h'] },
  { id: 'nurse', name: 'Nurse', scope: 'service', summary: 'Records vitals and supports care.', groups: ['wah4c', 'wah4h'] },
  { id: 'charge-nurse', name: 'Charge nurse', scope: 'service', summary: 'Leads a ward and signs off nursing work.', groups: ['wah4h'] },
  { id: 'midwife', name: 'Midwife', scope: 'service', summary: 'Registers patients and records maternal care.', groups: ['wah4c'] },
  { id: 'pharmacist', name: 'Pharmacist', scope: 'service', summary: 'Dispenses medicines and manages stock.', groups: ['wah4c', 'wah4h'] },
  { id: 'front-desk', name: 'Front desk', scope: 'service', summary: 'Registers patients and books appointments.', groups: ['wah4c', 'wah4h'] },
  { id: 'interop-operator', name: 'Interoperability operator', scope: 'service', summary: 'Reviews and retries data transfers.', groups: ['wah4pce'] },
];

export const USERS: UserAccount[] = [
  { id: 'u1', name: 'Dr. Elena Santos', email: 'elena.santos@wah.example', recoveryEmail: 'elena.santos@personal.example', roleId: 'physician', facilityId: 'f-sanvicente', group: 'wah4c', status: 'active', lastActive: ago(25 * MIN) },
  { id: 'u2', name: 'Dr. Marco Lim', email: 'marco.lim@wah.example', recoveryEmail: 'marco.lim@personal.example', roleId: 'nurse', facilityId: 'f-riverside-clinic', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR) },
  { id: 'u3', name: 'Ana Reyes', email: 'ana.reyes@wah.example', recoveryEmail: 'ana.reyes@personal.example', roleId: 'midwife', facilityId: 'f-tarlac', group: 'wah4c', status: 'inactive', lastActive: ago(52 * DAY) },
  { id: 'u4', name: 'Ramon Cruz', email: 'ramon.cruz@wah.example', recoveryEmail: null, roleId: 'pharmacist', facilityId: 'f-stamaria-rhu', group: 'wah4c', status: 'active', lastActive: ago(2 * HOUR) },
  { id: 'u6', name: 'Lara Mendoza', email: 'lara.mendoza@wah.example', recoveryEmail: 'lara.mendoza@personal.example', roleId: 'central-admin', facilityId: 'f-pce-hub', group: 'wah4pce', status: 'active', lastActive: ago(2 * MIN) },
  { id: 'u7', name: 'Dr. Patricia Gomez', email: 'patricia.gomez@wah.example', recoveryEmail: 'patricia.gomez@personal.example', roleId: 'physician', facilityId: 'f-riverside-hospital', group: 'wah4h', status: 'active', lastActive: ago(50 * MIN) },
  { id: 'u8', name: 'Marco Villanueva', email: 'marco.villanueva@wah.example', recoveryEmail: null, roleId: 'charge-nurse', facilityId: 'f-riverside-hospital', group: 'wah4h', status: 'active', lastActive: ago(6 * HOUR) },
  { id: 'u9', name: 'Ben Aquino', email: 'ben.aquino@wah.example', recoveryEmail: 'ben.aquino@personal.example', roleId: 'interop-operator', facilityId: 'f-pce-hub', group: 'wah4pce', status: 'active', lastActive: ago(10 * MIN) },
  { id: 'u10', name: 'Carlo Bautista', email: 'carlo.bautista@wah.example', recoveryEmail: 'carlo.bautista@personal.example', roleId: 'nurse', facilityId: 'f-stamaria-hospital', group: 'wah4h', status: 'deactivated', lastActive: ago(21 * DAY) },
  { id: 'u11', name: 'Ines Navarro', email: 'ines.navarro@wah.example', recoveryEmail: 'ines.navarro@personal.example', roleId: 'security-auditor', facilityId: 'f-pce-hub', group: 'wah4pce', status: 'active', lastActive: ago(1 * DAY) },
];

export const MODULES: ModuleEntry[] = [
  { id: 'm-patients', group: 'wah4c', name: 'Patients and households', summary: 'Registration, patient charts and household records.', state: 'on', facilities: 4, owner: 'WAHgyu' },
  { id: 'm-visits', group: 'wah4c', name: 'Visits and consultations', summary: 'Visit notes, vitals, diagnosis and prescriptions.', state: 'on', facilities: 4, owner: 'WAHgyu' },
  { id: 'm-pharmacy', group: 'wah4c', name: 'Medication dispensing', summary: 'Prescriptions to dispense, stock lots and removals.', state: 'on', facilities: 3, owner: 'WAHgyu' },
  { id: 'm-philhealth', group: 'wah4c', name: 'PhilHealth services', summary: 'E-claims, validation and submission to PhilHealth.', state: 'not-on', facilities: 0, owner: 'WAHgyu' },
  { id: 'm-dental', group: 'wah4c', name: 'Dental', summary: 'Dental visits, odontogram and procedures.', state: 'not-on', facilities: 0, owner: 'WAHgyu' },
  { id: 'm-ward', group: 'wah4h', name: 'Ward board', summary: 'Beds, occupancy and one-tap admission.', state: 'on', facilities: 2, owner: 'WAHter' },
  { id: 'm-admissions', group: 'wah4h', name: 'Admissions and discharge', summary: 'Admit, transfer and discharge inpatients.', state: 'on', facilities: 2, owner: 'WAHter' },
  { id: 'm-ews', group: 'wah4h', name: 'Early-warning scoring', summary: 'Vitals entry with a low, medium or high warning score.', state: 'on', facilities: 1, owner: 'WAHter' },
  { id: 'm-billing', group: 'wah4h', name: 'Inpatient billing', summary: 'Charge lines with amounts and payment status.', state: 'not-on', facilities: 0, owner: 'WAHter' },
  { id: 'm-transactions', group: 'wah4pce', name: 'Transaction log', summary: 'Every data transfer between WAH systems, with status.', state: 'on', facilities: 7, owner: 'WAH4PCE' },
  { id: 'm-sharing', group: 'wah4pce', name: 'Data-sharing approvals', summary: 'Requests for patient data, approved by the data owner.', state: 'on', facilities: 7, owner: 'WAH4PCE' },
  { id: 'm-quarantine', group: 'wah4pce', name: 'Quarantine review', summary: 'Inspect and release transfers held for checking.', state: 'config-failed', facilities: 0, owner: 'WAH4PCE' },
];

export const REQUESTS: ChangeRequest[] = [
  { id: 'r1', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Dr. Marco Lim at Riverside Clinic', detail: 'Role changes from Nurse to Charge nurse.', requestedBy: 'Riverside Clinic facility administrator', group: 'wah4c', facility: 'Riverside Clinic', requestedAt: ago(5 * DAY + 2 * HOUR), dueAt: ago(3 * DAY), status: 'pending', applied: false, userId: 'u2', newRoleId: 'charge-nurse' },
  { id: 'r2', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Joy dela Peña at San Vicente Rural Health Unit', detail: 'New Front desk account.', requestedBy: 'San Vicente facility administrator', group: 'wah4c', facility: 'San Vicente Rural Health Unit', requestedAt: ago(4 * DAY), dueAt: ago(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Joy dela Peña', email: 'joy.delapena@wah.example', roleId: 'front-desk', facilityId: 'f-sanvicente' } },
  { id: 'r3', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Dental for San Vicente Rural Health Unit', detail: 'Enable the Dental module. Provinces must be accredited first.', requestedBy: 'San Vicente facility administrator', group: 'wah4c', facility: 'San Vicente Rural Health Unit', requestedAt: ago(1 * DAY), dueAt: fromNow(2 * DAY), status: 'pending', applied: false, moduleId: 'm-dental' },
  { id: 'r4', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Tomas Rivera at Tarlac RHU', detail: 'New Facility administrator account.', requestedBy: 'Tarlac RHU facility administrator', group: 'wah4c', facility: 'Tarlac RHU', requestedAt: ago(6 * DAY), dueAt: ago(4 * DAY), status: 'pending', applied: false, newUser: { name: 'Tomas Rivera', email: 'tomas.rivera@wah.example', roleId: 'facility-admin', facilityId: 'f-tarlac' } },
  { id: 'r5', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Inpatient billing for Riverside General Hospital', detail: 'Enable the Inpatient billing module.', requestedBy: 'Riverside General Hospital facility administrator', group: 'wah4h', facility: 'Riverside General Hospital', requestedAt: ago(2 * DAY), dueAt: ago(0.5 * DAY), status: 'pending', applied: false, moduleId: 'm-billing' },
  { id: 'r6', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Ramon Cruz at Sta. Maria RHU', detail: 'Role changed from Front desk to Pharmacist.', requestedBy: 'Sta. Maria RHU facility administrator', group: 'wah4c', facility: 'Sta. Maria RHU', requestedAt: ago(9 * DAY), dueAt: ago(7 * DAY), status: 'approved', reviewedAt: ago(8 * DAY), reviewedBy: 'Lara Mendoza', applied: true, appliedAt: ago(8 * DAY), userId: 'u4', newRoleId: 'pharmacist' },
];

export const SESSIONS: SessionEntry[] = [
  { id: 's1', device: 'Chrome on Windows', person: 'Dr. Elena Santos', facility: 'San Vicente Rural Health Unit', group: 'wah4c', app: 'WAH4C', signedInAt: ago(6 * HOUR), lastActiveAt: ago(25 * MIN), status: 'active' },
  { id: 's2', device: 'Safari on iPhone', person: 'Dr. Marco Lim', facility: 'Riverside Clinic', group: 'wah4c', app: 'WAH4C', signedInAt: ago(2 * HOUR), lastActiveAt: ago(40 * MIN), status: 'active' },
  { id: 's3', device: 'Edge on Windows (shared laptop)', person: 'Marco Villanueva', facility: 'Riverside General Hospital', group: 'wah4h', app: 'WAH4H', signedInAt: ago(9 * HOUR), lastActiveAt: ago(6 * HOUR), status: 'active' },
  { id: 's4', device: 'Chrome on macOS', person: 'Ben Aquino', facility: 'WAH4PCE Exchange Hub', group: 'wah4pce', app: 'WAH4PCE', signedInAt: ago(3 * HOUR), lastActiveAt: ago(10 * MIN), status: 'active' },
  { id: 's5', device: 'Firefox on Linux', person: 'Dr. Patricia Gomez', facility: 'Riverside General Hospital', group: 'wah4h', app: 'WAHrden_Portal', signedInAt: ago(5 * HOUR), lastActiveAt: ago(50 * MIN), status: 'active' },
  { id: 's6', device: 'Chrome on Windows', person: 'Ramon Cruz', facility: 'Sta. Maria RHU', group: 'wah4c', app: 'WAH4C', signedInAt: ago(1 * DAY), lastActiveAt: ago(22 * HOUR), status: 'expired' },
];

export const AUDIT: AuditEvent[] = [
  { id: 'a1', useCase: 'UC-AGA-07', action: 'Authorized access to Patients and households', actorType: 'External_Service', actor: 'WAH4C', facility: 'San Vicente Rural Health Unit', group: 'wah4c', at: ago(25 * MIN), outcome: 'success', detail: 'Runtime authorization decision returned for Dr. Elena Santos.' },
  { id: 'a2', useCase: 'UC-AGA-07', action: 'Refused access to Inpatient billing reports', actorType: 'External_Service', actor: 'WAH4H', facility: 'Sta. Maria District Hospital', group: 'wah4h', at: ago(1 * HOUR), outcome: 'denied', detail: 'The Nurse role does not include billing reports. Nothing was changed.' },
  { id: 'a3', useCase: 'UC-IAL-02', action: 'Set an account to Inactive', actorType: 'System', actor: 'WAHrden scheduler', facility: 'Tarlac RHU', group: 'wah4c', at: ago(1 * DAY), outcome: 'success', detail: 'Ana Reyes had no successful sign-in for 51 days. Inactive alone does not deny access.' },
  { id: 'a4', useCase: 'UC-AGA-02', action: 'Assigned user access', actorType: 'User', actor: 'Lara Mendoza', facility: 'Sta. Maria RHU', group: 'wah4c', at: ago(8 * DAY), outcome: 'success', detail: 'Ramon Cruz: Front desk to Pharmacist.' },
  { id: 'a5', useCase: 'UC-ASS-03', action: 'Authenticate user', actorType: 'User', actor: 'Joy dela Peña', facility: 'San Vicente Rural Health Unit', group: 'wah4c', at: ago(4 * HOUR), outcome: 'denied', detail: 'Sign-in refused: the account does not exist yet.' },
  { id: 'a6', useCase: 'UC-FMG-03', action: 'Configure facility module availability', actorType: 'User', actor: 'Lara Mendoza', facility: 'WAH4PCE Exchange Hub', group: 'wah4pce', at: ago(15 * MIN), outcome: 'failure', detail: 'Quarantine review could not be set up. The module stays off.' },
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
  'central-admin': all('patients', 'visits', 'pharmacy', 'ward', 'vitals', 'transactions', 'sharing'),
  'facility-admin': ['patients:view', 'patients:change', 'visits:view', 'pharmacy:view', 'ward:view', 'vitals:view'],
  physician: ['patients:view', 'patients:change', 'visits:view', 'visits:change', 'visits:approve', 'pharmacy:view', 'ward:view', 'ward:change', 'vitals:view'],
  nurse: ['patients:view', 'visits:view', 'visits:change', 'ward:view', 'vitals:view', 'vitals:change'],
  'charge-nurse': ['patients:view', 'visits:view', 'visits:change', 'ward:view', 'ward:change', 'ward:approve', 'vitals:view', 'vitals:change', 'vitals:approve'],
  midwife: ['patients:view', 'patients:change', 'visits:view', 'visits:change'],
  pharmacist: ['patients:view', 'pharmacy:view', 'pharmacy:change', 'pharmacy:approve'],
  'front-desk': ['patients:view', 'patients:change', 'visits:view'],
  'security-auditor': ['patients:view', 'visits:view', 'pharmacy:view', 'ward:view', 'vitals:view', 'transactions:view', 'sharing:view'],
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
