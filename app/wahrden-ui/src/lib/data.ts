// DEMO DATA ONLY. Roles, modules, facility types and fields, and session fields follow the client's answers to the requirements
// questionnaire. Facility, people, request, session and audit records are invented samples. Times are relative to "now" so the
// prototype looks live. Replace with the WAH4Security API when it exists. Account statuses and request rules follow WAHrden v10.4.
import type {
  AuditEvent, ChangeRequest, Facility, FacilityType, Group, ModuleEntry, Role, RoleAccess, SessionEntry, UserAccount,
} from './types';

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const ago = (ms: number): string => new Date(NOW - ms).toISOString();
export const fromNow = (ms: number): string => new Date(NOW + ms).toISOString();

/** Questionnaire Section 5: an account with no sign-in for 51 days or more is Inactive. */
export const INACTIVE_AFTER_DAYS = 51;

export const GROUPS: Group[] = [
  { id: 'wah4c', name: 'WAH4Clinic', system: 'WAHgyu', summary: 'Rural health units and clinics', mark: 'WC' },
  { id: 'wah4h', name: 'WAH4Hospital', system: 'WAHter', summary: 'Hospitals and outpatient departments', mark: 'WH' },
];

/** The 13 modules the client listed in Section 12. All are "Currently Active". */
export const MODULE_LIST: { id: string; name: string; summary: string }[] = [
  { id: 'm-itr', name: 'Patient ITR', summary: 'Patient treatment record.' },
  { id: 'm-consult', name: 'Consultation', summary: 'Health program module.' },
  { id: 'm-animal', name: 'Animal Bite', summary: 'Health program module.' },
  { id: 'm-tb', name: 'Tuberculosis', summary: 'Health program module.' },
  { id: 'm-dental', name: 'Dental', summary: 'Health program module.' },
  { id: 'm-maternal', name: 'Maternal Care', summary: 'Health program module.' },
  { id: 'm-child', name: 'Child Care', summary: 'Health program module.' },
  { id: 'm-adolescent', name: 'Adolescent', summary: 'Health program module.' },
  { id: 'm-ncd', name: 'NCD', summary: 'Health program module.' },
  { id: 'm-death', name: 'Death', summary: 'Health program module.' },
  { id: 'm-nutrition', name: 'Nutrition', summary: 'Health program module.' },
  { id: 'm-mental', name: 'Mental Health', summary: 'Health program module.' },
  { id: 'm-fp', name: 'Family Planning', summary: 'Health program module.' },
];
const ALL_MODULE_IDS = MODULE_LIST.map((m) => m.id);

/**
 * Which modules each facility type has (Section 13). Rural Health Unit: all modules. Private facility with MCP: Maternal Care and Patient ITR.
 * Private facility with ABTC: the "ABTC Module", shown here as Animal Bite. The two YAKAP rows were hard to read in the questionnaire and are
 * assumed to share Patient ITR, Consultation and NCD. To confirm with the client.
 */
export const TYPE_MODULES: Record<FacilityType, string[]> = {
  'Rural Health Unit': ALL_MODULE_IDS,
  'Private YAKAP facility': ['m-itr', 'm-consult', 'm-ncd'],
  'OPD Hospital with YAKAP': ['m-itr', 'm-consult', 'm-ncd'],
  'Private facility with MCP': ['m-maternal', 'm-itr'],
  'Private facility with ABTC': ['m-animal'],
};

export const FACILITY_TYPES = Object.keys(TYPE_MODULES) as FacilityType[];

export function facilityModuleIds(f: Facility): string[] {
  return f.type === 'Client head office' ? ALL_MODULE_IDS : TYPE_MODULES[f.type];
}

const fac = (
  id: string, name: string, group: Facility['group'], type: Facility['type'], address: [string, string, string, string, string],
  phone: string, email: string, contactPerson: string, admins: string[], dohCode: string, philhealth: string,
  documents: Facility['documents'], active = true,
): Facility => ({
  id, name, group, type, street: address[0], barangay: address[1], city: address[2], region: address[3], postalCode: address[4],
  phone, email, contactPerson, admins, dohCode, philhealthAccreditation: philhealth, documents, active,
});
const ALL_DOCS = { cipherkey: true, moa: true, moaAnnexes: true, nda: true };

export const FACILITIES: Facility[] = [
  fac('f-qc', 'Quezon City Health Department', 'wah4h', 'OPD Hospital with YAKAP', ['12 Sample Street', 'Sample Barangay A', 'Quezon City', 'NCR', '1100'], '(02) 5550 0101', 'records@qch.example', 'Ms. Rosa Aquino', ['Admin Luz Dela Cruz', 'Admin Mario Lopez'], 'DOH-000101', 'PH-ACC-0101', ALL_DOCS),
  fac('f-marikina', 'Marikina Maternal Clinic', 'wah4c', 'Private facility with MCP', ['45 Sample Avenue', 'Sample Barangay B', 'Marikina City', 'NCR', '1800'], '(02) 5550 0102', 'admin@mmc.example', 'Dr. Fe Soriano', ['Dr. Fe Soriano'], 'DOH-000102', 'PH-ACC-0102', ALL_DOCS),
  fac('f-sanjose', 'San Jose Rural Health Unit', 'wah4c', 'Rural Health Unit', ['Sample Road', 'Sample Barangay C', 'San Jose', 'Region III', '3121'], '(044) 555 0103', 'rhu@sanjose.example', 'Nurse Carla Mana', ['Nurse Carla Mana'], 'DOH-000103', 'PH-ACC-0103', ALL_DOCS),
  fac('f-rizal', 'Rizal Animal Bite Center', 'wah4c', 'Private facility with ABTC', ['8 Sample Lane', 'Sample Barangay D', 'Antipolo', 'Region IV-A', '1870'], '(02) 5550 0104', 'abtc@rizal.example', 'Dr. Mark Reyes', ['Dr. Mark Reyes'], 'DOH-000104', 'PH-ACC-0104', ALL_DOCS),
  fac('f-pasig', 'Pasig Valley Clinic', 'wah4c', 'Private YAKAP facility', ['21 Sample Boulevard', 'Sample Barangay E', 'Pasig City', 'NCR', '1600'], '(02) 5550 0105', 'info@pvh.example', 'Admin Gloria Santos', ['Admin Gloria Santos'], 'DOH-000105', 'PH-ACC-0105', ALL_DOCS),
  fac('f-taguig', 'Taguig Health Center', 'wah4c', 'Rural Health Unit', ['3 Sample Street', 'Sample Barangay F', 'Taguig City', 'NCR', '1630'], '(02) 5550 0106', 'rhu@taguig.example', 'Nurse Pia Lim', ['Nurse Pia Lim'], 'DOH-000106', 'PH-ACC-0106', ALL_DOCS),
  fac('f-nueva', 'Nueva Ecija Provincial Hospital', 'wah4h', 'OPD Hospital with YAKAP', ['Sample Highway', 'Sample Barangay G', 'Cabanatuan', 'Region III', '3100'], '(044) 555 0107', 'opd@neph.example', 'Dr. Ben Castro', ['Dr. Ben Castro'], 'DOH-000107', 'PH-ACC-0107', ALL_DOCS),
  fac('f-bataan', 'Bataan Maternal Clinic', 'wah4c', 'Private facility with MCP', ['17 Sample Street', 'Sample Barangay H', 'Balanga', 'Region III', '2100'], '(047) 555 0108', 'mcp@bataan.example', 'Admin Susan Tan', ['Admin Susan Tan'], 'DOH-000108', 'PH-ACC-0108', { cipherkey: true, moa: true, moaAnnexes: false, nda: false }, false),
  fac('f-central', 'Client Head Office', 'wah4c', 'Client head office', ['Sample Building', 'Sample Barangay', 'Quezon City', 'NCR', '1100'], '(02) 5550 0100', 'headoffice@client.example', 'Super Administrator', ['Super Administrator'], 'Not applicable', 'Not applicable', ALL_DOCS),
];

/** Number of facilities that have each module available, from the facility types above. */
const facilitiesWith = (moduleId: string): number => FACILITIES.filter((f) => f.id !== 'f-central' && facilityModuleIds(f).includes(moduleId)).length;

export const ROLES: Role[] = [
  { id: 'supervisory', name: 'Super Admin', scope: 'central', summary: 'Sees all WAH groups. All modules and all functions. Owned by the client, who can have several. The client questionnaire calls this role Supervisory.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'None', wah4h: 'System Administrator (possibly)' } },
  { id: 'administrator', name: 'Administrator', scope: 'facility', summary: 'The facility admin. All modules and all functions. Manages the people of their own facility, or several facilities.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Facility Administrator', wah4h: 'Hospital Administrator' } },
  { id: 'physician', name: 'Physician', scope: 'service', summary: 'Views and edits all modules. Patient ITR is view only.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Physician', wah4h: 'Doctor' } },
  { id: 'nurse', name: 'Nurse', scope: 'service', summary: 'Registers and profiles patients, takes vital signs, generates reports.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Healthcare Facility User', wah4h: 'Nurse' } },
  { id: 'encoder', name: 'Encoder', scope: 'service', summary: 'Registers patients and submits PhilHealth claims.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Healthcare Facility User', wah4h: 'Patient Registrar or Billing Staff' } },
  { id: 'dentist', name: 'Dentist', scope: 'service', summary: 'Full access to the oral health module.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Dentist', wah4h: 'None' } },
  { id: 'medical-technologist', name: 'Medical Technologist', scope: 'service', summary: 'Encodes laboratory results and views consultations.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Ancillary Staff', wah4h: 'Ancillary Staff' } },
  { id: 'pharmacy', name: 'Pharmacy', scope: 'service', summary: 'Dispenses medicine and views consultations.', groups: ['wah4c', 'wah4h'], appRoles: { wah4c: 'Pharmacist', wah4h: 'Pharmacist' } },
];

/**
 * Questionnaire Section 7, kept in the client's words. The client gave it as an example format, not their final matrix, so the
 * pairing of modules to functions inside one role is not claimed here. Nothing on screen edits it.
 */
export const ROLE_ACCESS: Record<string, RoleAccess> = {
  supervisory: { modules: ['All modules'], functions: ['All functions'] },
  administrator: { modules: ['All modules'], functions: ['All functions'] },
  physician: { modules: ['All modules'], functions: ['View and edit', 'View only for Patient ITR'] },
  nurse: {
    modules: ['Patient registration', 'Profiling', 'Vital signs', 'All health modules'],
    functions: ['Create and edit modules and Patient ITR', 'Generate reports', 'View consultation and final diagnosis', 'Submit PhilHealth claims'],
  },
  encoder: {
    modules: ['Patient registration', 'Profiling', 'PhilHealth information', 'Claims submission'],
    functions: ['Create and edit', 'Submit PhilHealth claims'],
  },
  dentist: { modules: ['Oral health'], functions: ['Full access to the module'] },
  'medical-technologist': { modules: ['Laboratory module'], functions: ['Encode results', 'View consultation'] },
  pharmacy: { modules: ['Prescription module'], functions: ['Dispense medicine', 'View consultation'] },
};

/** Questionnaire Section 6: who is responsible for what. The facility-onboarding approver is left out: Sections 2 and 6 name different offices. */
export const RESPONSIBILITIES: { task: string; office: string }[] = [
  { task: 'Manage WAH facilities', office: 'Tech Supervisor' },
  { task: 'Manage users', office: 'Tech Team' },
  { task: 'Approve user onboarding', office: 'Tech Team' },
  { task: 'Review access changes', office: 'Tech Team' },
  { task: 'Review operational and security information', office: 'Tech Team' },
  { task: 'Manage facility module availability', office: 'Health Program Partner' },
  { task: 'Generate and review reports', office: 'Health Program Partner' },
];

export const USERS: UserAccount[] = [
  { id: 'u1', name: 'Dr. Maria Santos', email: 'm.santos@qdh.gov.ph', recoveryEmail: 'maria.santos@personal.example', roleIds: ['physician'], facilityId: 'f-qc', group: 'wah4h', status: 'active', lastActive: ago(10 * MIN) },
  { id: 'u2', name: 'Nurse Ana Reyes', email: 'a.reyes@mmc.gov.ph', recoveryEmail: 'ana.reyes@personal.example', roleIds: ['nurse'], facilityId: 'f-marikina', group: 'wah4c', status: 'active', lastActive: ago(2 * HOUR) },
  { id: 'u3', name: 'Dr. Jose Cruz', email: 'j.cruz@rhu-sanjose.ph', recoveryEmail: null, roleIds: ['physician'], facilityId: 'f-sanjose', group: 'wah4c', status: 'active', lastActive: ago(20 * HOUR) },
  { id: 'u4', name: 'Admin Luz Dela Cruz', email: 'l.delacruz@qdh.gov.ph', recoveryEmail: 'luz.delacruz@personal.example', roleIds: ['administrator'], facilityId: 'f-qc', group: 'wah4h', status: 'active', lastActive: ago(5 * HOUR) },
  { id: 'u5', name: 'Daniel Santos', email: 'd.santos@rizal.doh.gov.ph', recoveryEmail: null, roleIds: ['encoder'], facilityId: 'f-rizal', group: 'wah4c', status: 'deactivated', lastActive: ago(2 * DAY) },
  { id: 'u6', name: 'Dr. Carmen Villanueva', email: 'c.villanueva@pvh.gov.ph', recoveryEmail: 'carmen.v@personal.example', roleIds: ['physician'], facilityId: 'f-pasig', group: 'wah4c', status: 'inactive', lastActive: ago((INACTIVE_AFTER_DAYS + 3) * DAY) },
  { id: 'u7', name: 'Nurse Pedro Bautista', email: 'p.bautista@mmc.gov.ph', recoveryEmail: 'pedro.b@personal.example', roleIds: ['nurse', 'encoder'], facilityId: 'f-marikina', group: 'wah4c', status: 'active', lastActive: ago(35 * MIN) },
  { id: 'u8', name: 'Dr. Ramon Garcia', email: 'r.garcia@taguig.doh.ph', recoveryEmail: 'ramon.garcia@personal.example', roleIds: ['physician'], facilityId: 'f-taguig', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR) },
  { id: 'u9', name: 'Super Administrator', email: 'admin@wah.gov.ph', recoveryEmail: 'admin.recovery@wah.gov.ph', roleIds: ['supervisory'], facilityId: 'f-central', group: 'wah4c', status: 'active', lastActive: ago(1 * MIN) },
  { id: 'u10', name: 'Rafael Mendoza', email: 'r.mendoza@wah.gov.ph', recoveryEmail: 'rafael.m@personal.example', roleIds: ['supervisory'], facilityId: 'f-central', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR) },
];

export const MODULES: ModuleEntry[] = MODULE_LIST.map((m) => ({ ...m, state: 'on' as const, facilities: facilitiesWith(m.id) }));

/** Facilities shown in the module assignment grid: every client facility, not the central office. */
export const MATRIX_FACILITIES = FACILITIES.filter((f) => f.id !== 'f-central').map((f) => f.id);

export const REQUESTS: ChangeRequest[] = [
  { id: 'r1', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Nurse Ana Reyes at Marikina Maternal Clinic', detail: 'Role changes from Nurse to Encoder.', requestedBy: 'Dr. Fe Soriano, facility administrator', group: 'wah4c', facility: 'Marikina Maternal Clinic', requestedAt: ago(5 * DAY + 2 * HOUR), dueAt: ago(3 * DAY), status: 'pending', applied: false, userId: 'u2', newRoleId: 'encoder' },
  { id: 'r2', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Joy dela Peña at San Jose Rural Health Unit', detail: 'New Encoder account.', requestedBy: 'Nurse Carla Mana, facility administrator', group: 'wah4c', facility: 'San Jose Rural Health Unit', requestedAt: ago(4 * DAY), dueAt: ago(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Joy dela Peña', email: 'j.delapena@rhu-sanjose.ph', roleId: 'encoder', facilityId: 'f-sanjose' } },
  { id: 'r3', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Nutrition for Pasig Valley Clinic', detail: 'Turn on the Nutrition module.', requestedBy: 'Admin Gloria Santos, facility administrator', group: 'wah4c', facility: 'Pasig Valley Clinic', requestedAt: ago(1 * DAY), dueAt: fromNow(2 * DAY), status: 'pending', applied: false, moduleId: 'm-nutrition' },
  { id: 'r4', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Dr. Lito Ramos at Nueva Ecija Provincial Hospital', detail: 'New Physician account.', requestedBy: 'Dr. Ben Castro, facility administrator', group: 'wah4h', facility: 'Nueva Ecija Provincial Hospital', requestedAt: ago(2 * DAY), dueAt: fromNow(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Dr. Lito Ramos', email: 'l.ramos@neph.gov.ph', roleId: 'physician', facilityId: 'f-nueva' } },
  { id: 'r5', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Consultation for Rizal Animal Bite Center', detail: 'Turn on the Consultation module.', requestedBy: 'Dr. Mark Reyes, facility administrator', group: 'wah4c', facility: 'Rizal Animal Bite Center', requestedAt: ago(3 * DAY), dueAt: fromNow(4 * DAY), status: 'pending', applied: false, moduleId: 'm-consult' },
  { id: 'r6', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Dr. Ramon Garcia at Taguig Health Center', detail: 'Role changes from Physician to Administrator.', requestedBy: 'Nurse Pia Lim, facility administrator', group: 'wah4c', facility: 'Taguig Health Center', requestedAt: ago(6 * DAY), dueAt: ago(2 * DAY), status: 'pending', applied: false, userId: 'u8', newRoleId: 'administrator' },
];

const sess = (
  id: string, person: string, facility: string, group: SessionEntry['group'], app: SessionEntry['app'],
  device: string, browser: string, ip: string, startedAgo: number,
): SessionEntry => ({
  id, person, facility, group, app, device, browser, ip,
  signedInAt: ago(startedAgo), lastActiveAt: ago(Math.min(startedAgo, 8 * MIN)), status: 'active',
});

export const SESSIONS: SessionEntry[] = [
  sess('SES-8821', 'Dr. Maria Santos', 'Quezon City Health Department', 'wah4h', 'WAH4H', 'Windows 11 laptop', 'Chrome 124', '192.168.10.22', 380 * MIN),
  sess('SES-8820', 'Admin Luz Dela Cruz', 'Quezon City Health Department', 'wah4h', 'WAHrden_Portal', 'Windows 10 desktop', 'Edge 122', '192.168.10.10', 317 * MIN),
  sess('SES-8818', 'Dr. Jose Cruz', 'San Jose Rural Health Unit', 'wah4c', 'WAH4C', 'MacBook', 'Safari 17', '203.177.45.12', 240 * MIN),
  sess('SES-8814', 'Nurse Ana Reyes', 'Marikina Maternal Clinic', 'wah4c', 'WAH4C', 'Android 14 phone', 'Chrome 123', '192.168.20.45', 212 * MIN),
  sess('SES-8810', 'Dr. Ramon Garcia', 'Taguig Health Center', 'wah4c', 'WAH4C', 'Ubuntu desktop', 'Firefox 125', '10.0.50.44', 92 * MIN),
];

const ev = (
  id: string, minutesAgo: number, severity: AuditEvent['severity'], useCase: string, action: string, actorType: AuditEvent['actorType'],
  actor: string, facility: string, group: AuditEvent['group'], outcome: AuditEvent['outcome'], detail: string, ip: string, device: string,
): AuditEvent => ({ id, at: ago(minutesAgo * MIN), severity, useCase, action, actorType, actor, facility, group, outcome, detail, ip, device });

export const AUDIT: AuditEvent[] = [
  ev('a1', 0, 'info', 'UC-AGA-02', 'Assigned Administrator to Quezon City Health Department', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Administrator role assigned for Quezon City Health Department.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a2', 4, 'medium', 'UC-FMG-03', 'Turned on Maternal Care at San Jose Rural Health Unit', 'User', 'Super Administrator', 'San Jose Rural Health Unit', 'wah4c', 'success', 'Module activation recorded.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a3', 17, 'critical', 'UC-ASS-03', 'Sign-in refused for d.santos@rizal.doh.gov.ph', 'User', 'Unknown', 'Rizal Animal Bite Center', 'wah4c', 'denied', 'Repeated failed sign-in from an unrecognised device.', '103.25.89.41', 'Firefox / Android'),
  ev('a4', 23, 'info', 'UC-IAL-01', 'Created user p.bautista', 'User', 'fa.reyes@mmc.gov.ph', 'Marikina Maternal Clinic', 'wah4c', 'success', 'New account created by the facility administrator.', '192.168.1.45', 'Chrome / macOS'),
  ev('a5', 34, 'high', 'UC-AGA-01', 'Changed access for the Nurse role: report generation', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Reason recorded with the change.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a6', 48, 'critical', 'UC-IAL-02', 'Deactivated account d.santos@rizal.doh.gov.ph', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Account deactivated. Open sessions were ended.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a7', 61, 'medium', 'UC-FMG-03', 'Assigned NCD to 8 facilities', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Bulk module assignment.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a8', 80, 'low', 'UC-ASS-02', 'Recovered account access by email', 'System', 'WAHrden', 'Marikina Maternal Clinic', 'wah4c', 'success', 'A recovery link was sent to the registered recovery email.', '10.0.0.1', 'System'),
  ev('a9', 104, 'medium', 'UC-OSO-02', 'Generated the Patient Report for June', 'User', 'm.santos@qdh.gov.ph', 'Quezon City Health Department', 'wah4h', 'success', 'Export recorded.', '192.168.10.22', 'Chrome / Windows 11'),
  ev('a10', 122, 'high', 'UC-IAL-02', 'Deactivated account temp.user@qdh.gov.ph', 'User', 'fa.delacruz@qdh.gov.ph', 'Quezon City Health Department', 'wah4h', 'success', 'Temporary account deactivated.', '192.168.10.10', 'Edge / Windows 10'),
  ev('a11', 152, 'info', 'UC-OSO-01', 'Reviewed the operational overview', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Overview opened by the administrator.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a12', 170, 'critical', 'UC-ASS-03', 'Sign-in refused for c.villanueva@pvh.gov.ph', 'User', 'Unknown', 'Pasig Valley Clinic', 'wah4c', 'denied', 'Repeated failed sign-in from an unrecognised device.', '45.32.11.98', 'Chrome / Android'),
];

export function groupName(id: string): string {
  return GROUPS.find((g) => g.id === id)?.name ?? id;
}
export function facilityName(id: string): string {
  return FACILITIES.find((f) => f.id === id)?.name ?? id;
}
export function roleName(id: string): string {
  return ROLES.find((r) => r.id === id)?.name ?? id;
}
export function roleNames(ids: string[]): string {
  return ids.map(roleName).join(', ');
}
