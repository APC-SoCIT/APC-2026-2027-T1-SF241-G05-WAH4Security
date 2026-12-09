// DEMO DATA ONLY. Roles, facility types and fields, and session fields follow the client's answers to the requirements questionnaire.
// Modules, facilities and people mirror what the server holds (backend seeds: 15 WAH4Clinic modules, 10 demo facilities, 22 demo people), so
// the sample accounts look like the live system. Request, session and audit records are invented samples. Times are relative to "now" so the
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

/** The 15 WAH4Clinic modules the server holds (backend seeds/catalog.json). All are on. */
export const MODULE_LIST: { id: string; name: string; summary: string }[] = [
  { id: 'm-appointments', name: 'Appointments', summary: 'WAH4Clinic module.' },
  { id: 'm-dental-consultation', name: 'Dental Consultation', summary: 'WAH4Clinic module.' },
  { id: 'm-facility-settings', name: 'Facility Settings', summary: 'WAH4Clinic module.' },
  { id: 'm-general-consultation', name: 'General Consultation', summary: 'WAH4Clinic module.' },
  { id: 'm-laboratory', name: 'Laboratory', summary: 'WAH4Clinic module.' },
  { id: 'm-patient', name: 'Patient', summary: 'WAH4Clinic module.' },
  { id: 'm-pharmacy', name: 'Pharmacy', summary: 'WAH4Clinic module.' },
  { id: 'm-philhealth', name: 'PhilHealth', summary: 'WAH4Clinic module.' },
  { id: 'm-portal', name: 'Portal', summary: 'WAH4Clinic module.' },
  { id: 'm-prescriptions', name: 'Prescriptions', summary: 'WAH4Clinic module.' },
  { id: 'm-profile', name: 'Profile', summary: 'WAH4Clinic module.' },
  { id: 'm-record-access', name: 'Record Access', summary: 'WAH4Clinic module.' },
  { id: 'm-reference', name: 'Reference', summary: 'WAH4Clinic module.' },
  { id: 'm-referrals', name: 'Referrals', summary: 'WAH4Clinic module.' },
  { id: 'm-ai', name: 'AI', summary: 'WAH4Clinic module.' },
];
const ALL_MODULE_IDS = MODULE_LIST.map((m) => m.id);

/**
 * Which modules each facility type starts with. The server gives a new facility the modules of its type; until the client says which of the 15
 * each type gets, every type starts with all of them (as the demo facilities on the server do).
 */
export const TYPE_MODULES: Record<FacilityType, string[]> = {
  'Rural Health Unit': ALL_MODULE_IDS,
  'Private YAKAP facility': ALL_MODULE_IDS,
  'OPD Hospital with YAKAP': ALL_MODULE_IDS,
  'Private facility with MCP': ALL_MODULE_IDS,
  'Private facility with ABTC': ALL_MODULE_IDS,
};

export const FACILITY_TYPES = Object.keys(TYPE_MODULES) as FacilityType[];

export function facilityModuleIds(f: Facility): string[] {
  return f.type === 'Client head office' ? ALL_MODULE_IDS : TYPE_MODULES[f.type];
}

const fac = (
  id: string, name: string, group: Facility['group'], type: Facility['type'], address: [string, string, string, string, string], province: string,
  phone: string, email: string, contactPerson: string, admins: string[], dohCode: string, philhealth: string,
  documents: Facility['documents'], active = true,
): Facility => ({
  id, name, group, type, street: address[0], barangay: address[1], city: address[2], region: address[3], province, postalCode: address[4],
  phone, email, contactPerson, admins, dohCode, philhealthAccreditation: philhealth, documents, active,
});
const ALL_DOCS = { cipherkey: true, moa: true, moaAnnexes: true, nda: true };

export const FACILITIES: Facility[] = [
  fac('f-mnl', 'Sample Barangay Health Station – Ermita, Manila', 'wah4c', 'Rural Health Unit', ['100 Sample Street', 'Ermita', 'Manila', 'NCR', '1000'], 'Metro Manila', '(02) 5550 0101', 'info@mnl.example', 'Eduardo Pineda Soriano', ['Eduardo Pineda Soriano'], 'DEMO-DOH-0001', 'DEMO-PHIC-0001', ALL_DOCS),
  fac('f-qzn', 'Sample Health Center – Bagong Pag-asa, Quezon City', 'wah4c', 'Rural Health Unit', ['200 Sample Avenue', 'Bagong Pag-asa', 'Quezon City', 'NCR', '1105'], 'Metro Manila', '(02) 5550 0102', 'info@qzn.example', 'Rosalinda Abad Javier', ['Rosalinda Abad Javier'], 'DEMO-DOH-0002', 'DEMO-PHIC-0002', ALL_DOCS),
  fac('f-mkt', 'Sample Community Clinic – Poblacion, Makati', 'wah4c', 'Private facility with MCP', ['300 Sample Road', 'Poblacion', 'Makati', 'NCR', '1210'], 'Metro Manila', '(02) 5550 0103', 'info@mkt.example', 'Victor Samson Robles', ['Victor Samson Robles'], 'DEMO-DOH-0003', 'DEMO-PHIC-0003', ALL_DOCS),
  fac('f-psg', 'Sample Rural Health Unit – Kapitolyo, Pasig', 'wah4c', 'Rural Health Unit', ['400 Sample Street', 'Kapitolyo', 'Pasig', 'NCR', '1603'], 'Metro Manila', '(02) 5550 0104', 'info@psg.example', 'Facility contact', [], 'DEMO-DOH-0004', 'DEMO-PHIC-0004', ALL_DOCS),
  fac('f-tgg', 'Sample Barangay Health Station – Ususan, Taguig', 'wah4c', 'Rural Health Unit', ['500 Sample Lane', 'Ususan', 'Taguig', 'NCR', '1639'], 'Metro Manila', '(02) 5550 0105', 'info@tgg.example', 'Facility contact', [], 'DEMO-DOH-0005', 'DEMO-PHIC-0005', ALL_DOCS),
  fac('f-cln', 'Sample Health Center – Bagong Silang, Caloocan', 'wah4c', 'Rural Health Unit', ['600 Sample Street', 'Bagong Silang', 'Caloocan', 'NCR', '1428'], 'Metro Manila', '(02) 5550 0106', 'info@cln.example', 'Facility contact', [], 'DEMO-DOH-0006', 'DEMO-PHIC-0006', ALL_DOCS),
  fac('f-mkn', 'Sample Barangay Health Center – Concepcion Uno, Marikina', 'wah4c', 'Rural Health Unit', ['700 Sample Avenue', 'Concepcion Uno', 'Marikina', 'NCR', '1807'], 'Metro Manila', '(02) 5550 0107', 'info@mkn.example', 'Facility contact', [], 'DEMO-DOH-0007', 'DEMO-PHIC-0007', ALL_DOCS),
  fac('f-prq', 'Sample General Hospital – San Dionisio, Parañaque', 'wah4h', 'OPD Hospital with YAKAP', ['800 Sample Road', 'San Dionisio', 'Parañaque', 'NCR', '1700'], 'Metro Manila', '(02) 5550 0108', 'info@prq.example', 'Melissa Tan Agustin', ['Melissa Tan Agustin'], 'DEMO-DOH-0008', 'DEMO-PHIC-0008', ALL_DOCS),
  fac('f-lps', 'Sample Community Clinic – Almanza Uno, Las Piñas', 'wah4c', 'Private facility with MCP', ['900 Sample Street', 'Almanza Uno', 'Las Piñas', 'NCR', '1750'], 'Metro Manila', '(02) 5550 0109', 'info@lps.example', 'Facility contact', [], 'DEMO-DOH-0009', 'DEMO-PHIC-0009', ALL_DOCS),
  fac('f-vlz', 'Sample Rural Health Unit – Malinta, Valenzuela', 'wah4c', 'Rural Health Unit', ['1000 Sample Lane', 'Malinta', 'Valenzuela', 'NCR', '1440'], 'Metro Manila', '(02) 5550 0110', 'info@vlz.example', 'Facility contact', [], 'DEMO-DOH-0010', 'DEMO-PHIC-0010', ALL_DOCS),
  fac('f-central', 'Client Head Office', 'wah4c', 'Client head office', ['Sample Building', 'Sample Barangay', 'Quezon City', 'NCR', '1100'], 'Metro Manila', '(02) 5550 0100', 'headoffice@client.example', 'Super Administrator', ['Super Administrator'], 'Not applicable', 'Not applicable', ALL_DOCS),
];

/** Number of facilities that have each module available, from the facility types above. */
const facilitiesWith = (moduleId: string): number => FACILITIES.filter((f) => f.id !== 'f-central' && facilityModuleIds(f).includes(moduleId)).length;

export const ROLES: Role[] = [
  { id: 'supervisory', name: 'Super Admin', scope: 'central', summary: 'Works across more than one facility and sees all systems. All modules and all functions. The client questionnaire calls this role Supervisory, and the client confirmed it is the Super Admin.', groups: ['wah4c', 'wah4h'], holders: ['Department Head', 'Medical Health Officer', 'WAH Health Program Partner', 'These can all transfer people to different facilities.'], appRoles: { wah4c: 'None', wah4h: 'System Administrator (possibly)' } },
  { id: 'administrator', name: 'Facility Admin', scope: 'facility', summary: 'The Facility Admin, for one facility. All modules and all functions. Responsible for that facility\'s roles and access (RBAC), its people and its administrative work.', groups: ['wah4c', 'wah4h'], holders: ['Physician (RBAC Manager)', 'Admin Point Person (RBAC Manager)'], appRoles: { wah4c: 'Facility Administrator', wah4h: 'Hospital Administrator' } },
  { id: 'physician', name: 'Physician', scope: 'service', summary: 'Views and edits all modules. Patient ITR is view only.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Physician', wah4h: 'Doctor' } },
  { id: 'nurse', name: 'Nurse', scope: 'service', summary: 'Registers and profiles patients, takes vital signs, generates reports.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Healthcare Facility User', wah4h: 'Nurse' } },
  { id: 'encoder', name: 'Encoder', scope: 'service', summary: 'Registers patients and submits PhilHealth claims.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Healthcare Facility User', wah4h: 'Patient Registrar or Billing Staff' } },
  { id: 'dentist', name: 'Dentist', scope: 'service', summary: 'Full access to the oral health module.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Dentist', wah4h: 'None' } },
  { id: 'medical-technologist', name: 'Medical Technologist', scope: 'service', summary: 'Encodes laboratory results and views consultations.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Ancillary Staff', wah4h: 'Ancillary Staff' } },
  { id: 'pharmacy', name: 'Pharmacy', scope: 'service', summary: 'Dispenses medicine and views consultations.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Pharmacist', wah4h: 'Pharmacist' } },
  { id: 'mho', name: 'Medical Health Officer', scope: 'service', summary: 'Views and records consultations, handles referrals and reviews record access and reference data.', groups: ['wah4c', 'wah4h'], holders: [], appRoles: { wah4c: 'Medical Health Officer', wah4h: 'None' } },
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
  mho: { modules: ['General Consultation', 'Referrals', 'Record Access', 'Reference'], functions: ['View and record consultations', 'Create referrals', 'View record access history'] },
};

/**
 * Who is responsible for what. Section 6 of the questionnaire plus the client's follow-up answers (items 2 to 4 and the policy decisions).
 * "Boss Myk" is how the client named the lead Super Admin; the questionnaire also calls this person "Sir Mike".
 */
export const RESPONSIBILITIES: { task: string; office: string }[] = [
  { task: 'Create facilities and choose which modules each facility can open', office: 'Super Admin (Boss Myk) alone' },
  { task: 'Activate and deactivate facilities, transfer accounts, assign an RBAC Manager and grant permission', office: 'Super Admin: Boss Myk and the Tech Team' },
  { task: 'Access to every YAKAP and E-Claims module', office: 'WAH Health Program Partner' },
  { task: 'The same as the Health Program Partner, and also add user accounts to facilities', office: 'Tech Team' },
  { task: 'Manage the roles, access, people and administrative work of one facility', office: 'Facility Admin' },
  { task: 'Approve and apply an access change', office: 'Super Admin (the same person may do both)' },
  { task: 'Review operational and security information', office: 'Tech Team' },
  { task: 'Generate and review reports', office: 'Health Program Partner' },
];

/** The facility onboarding process the client described (follow-up answer, item 3). */
export const ONBOARDING_STEPS: string[] = [
  'A WAH facility refers the new facility.',
  'The new facility gives a proposal presentation.',
  'When the proposal is accepted, the Super Admin starts the onboarding.',
  'Special cases, for example facilities that were not referred, go to the Executive Director.',
];

/** Who is told when access changes (follow-up answer, item 7). A major change is a move to another facility, a role change that adds or removes admin rights, or a deactivation. */
export const NOTIFY_MAJOR = 'the Tech Team and Boss Myk';
export const NOTIFY_FACILITY = 'the Facility Admin';

/** The 22 demo people the server holds: one Super Admin, four Facility Admins (@wah.admin.com) and 17 facility employees (@wah.com). */
export const USERS: UserAccount[] = [
  { id: 'u9', name: 'Teresa Magbanua Alcantara', email: 'superadmin@wah.admin.com', recoveryEmail: null, roleIds: ['supervisory'], facilityId: 'f-central', group: 'wah4c', status: 'active', lastActive: ago(1 * MIN) },
  { id: 'u4', name: 'Eduardo Pineda Soriano', email: 'admin.manila@wah.admin.com', recoveryEmail: null, roleIds: ['administrator'], facilityId: 'f-mnl', group: 'wah4c', status: 'active', lastActive: ago(5 * HOUR) },
  { id: 'u15', name: 'Rosalinda Abad Javier', email: 'admin.quezoncity@wah.admin.com', recoveryEmail: null, roleIds: ['administrator'], facilityId: 'f-qzn', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR) },
  { id: 'u16', name: 'Victor Samson Robles', email: 'admin.makati@wah.admin.com', recoveryEmail: null, roleIds: ['administrator'], facilityId: 'f-mkt', group: 'wah4c', status: 'active', lastActive: ago(7 * HOUR) },
  { id: 'u17', name: 'Melissa Tan Agustin', email: 'admin.paranaque@wah.admin.com', recoveryEmail: null, roleIds: ['administrator'], facilityId: 'f-prq', group: 'wah4h', status: 'active', lastActive: ago(4 * HOUR) },
  { id: 'u18', name: 'Jose Rizal Santos', email: 'jose.rizal.santos@wah.com', recoveryEmail: null, roleIds: ['mho'], facilityId: 'f-mnl', group: 'wah4c', status: 'active', lastActive: ago(10 * MIN) },
  { id: 'u19', name: 'Maria Clara Reyes Dela Cruz', email: 'maria.clara.delacruz@wah.com', recoveryEmail: null, roleIds: ['physician'], facilityId: 'f-mnl', group: 'wah4c', status: 'active', lastActive: ago(2 * HOUR) },
  { id: 'u20', name: 'Ana Mae Lopez Bautista', email: 'ana.mae.bautista@wah.com', recoveryEmail: null, roleIds: ['nurse'], facilityId: 'f-mnl', group: 'wah4c', status: 'active', lastActive: ago(35 * MIN) },
  { id: 'u21', name: 'Ramon Garcia Villanueva', email: 'ramon.villanueva@wah.com', recoveryEmail: null, roleIds: ['medical-technologist'], facilityId: 'f-mnl', group: 'wah4c', status: 'active', lastActive: ago(20 * HOUR) },
  { id: 'u22', name: 'Liza Torres Mendoza', email: 'liza.mendoza@wah.com', recoveryEmail: null, roleIds: ['encoder'], facilityId: 'f-mnl', group: 'wah4c', status: 'pending', activation: 'sent', lastActive: ago(2 * HOUR) },
  { id: 'u23', name: 'Paolo Ramos Aquino', email: 'paolo.aquino@wah.com', recoveryEmail: null, roleIds: ['physician'], facilityId: 'f-qzn', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR) },
  { id: 'u24', name: 'Kristine Castro Navarro', email: 'kristine.navarro@wah.com', recoveryEmail: null, roleIds: ['dentist'], facilityId: 'f-qzn', group: 'wah4c', status: 'active', lastActive: ago(6 * HOUR) },
  { id: 'u25', name: 'Jerome Flores Pascual', email: 'jerome.pascual@wah.com', recoveryEmail: null, roleIds: ['pharmacy'], facilityId: 'f-qzn', group: 'wah4c', status: 'active', lastActive: ago(1 * DAY) },
  { id: 'u26', name: 'Grace Domingo Manalo', email: 'grace.manalo@wah.com', recoveryEmail: null, roleIds: ['nurse'], facilityId: 'f-qzn', group: 'wah4c', status: 'inactive', lastActive: ago((INACTIVE_AFTER_DAYS + 3) * DAY) },
  { id: 'u27', name: 'Rhea Lim Salazar', email: 'rhea.salazar@wah.com', recoveryEmail: null, roleIds: ['nurse'], facilityId: 'f-mkt', group: 'wah4c', status: 'active', lastActive: ago(45 * MIN) },
  { id: 'u28', name: 'Antonio Cruz Lacson', email: 'antonio.lacson@wah.com', recoveryEmail: null, roleIds: ['physician'], facilityId: 'f-mkt', group: 'wah4c', status: 'active', lastActive: ago(9 * HOUR) },
  { id: 'u29', name: 'Joy Santiago Fernandez', email: 'joy.fernandez@wah.com', recoveryEmail: null, roleIds: ['encoder'], facilityId: 'f-mkt', group: 'wah4c', status: 'active', lastActive: ago(2 * DAY) },
  { id: 'u30', name: 'Mark Rivera Gonzales', email: 'mark.gonzales@wah.com', recoveryEmail: null, roleIds: ['medical-technologist'], facilityId: 'f-mkt', group: 'wah4c', status: 'deactivated', lastActive: ago(2 * DAY) },
  { id: 'u31', name: 'Carla Mercado Dizon', email: 'carla.dizon@wah.com', recoveryEmail: null, roleIds: ['physician'], facilityId: 'f-prq', group: 'wah4h', status: 'active', lastActive: ago(4 * HOUR) },
  { id: 'u32', name: 'Noel Bernardo Tolentino', email: 'noel.tolentino@wah.com', recoveryEmail: null, roleIds: ['nurse'], facilityId: 'f-prq', group: 'wah4h', status: 'active', lastActive: ago(80 * MIN) },
  { id: 'u33', name: 'Bea Valdez Ocampo', email: 'bea.ocampo@wah.com', recoveryEmail: null, roleIds: ['pharmacy'], facilityId: 'f-prq', group: 'wah4h', status: 'active', lastActive: ago(5 * HOUR) },
  { id: 'u34', name: 'Rafael Ignacio Cortez', email: 'rafael.cortez@wah.com', recoveryEmail: null, roleIds: ['encoder'], facilityId: 'f-prq', group: 'wah4h', status: 'pending', activation: 'failed', lastActive: ago(1 * DAY) },
];

export const MODULES: ModuleEntry[] = MODULE_LIST.map((m) => ({ ...m, state: 'on' as const, facilities: facilitiesWith(m.id) }));

/** Facilities shown in the module assignment grid: every client facility, not the central office. */
/** Facilities shown in the module grid. A function, so facilities added while the app runs are included. */
export const matrixFacilities = (): string[] => FACILITIES.filter((f) => f.id !== 'f-central').map((f) => f.id);

export const REQUESTS: ChangeRequest[] = [
  { id: 'r1', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Ana Mae Lopez Bautista at Sample Barangay Health Station – Ermita, Manila', detail: 'Role changes from Nurse to Encoder.', requestedBy: 'Eduardo Pineda Soriano, facility administrator', group: 'wah4c', facility: 'Sample Barangay Health Station – Ermita, Manila', requestedAt: ago(5 * DAY + 2 * HOUR), dueAt: ago(3 * DAY), status: 'pending', applied: false, userId: 'u20', newRoleId: 'encoder' },
  { id: 'r2', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Lourdes Rivera Santos at Sample Health Center – Bagong Pag-asa, Quezon City', detail: 'New Encoder account.', requestedBy: 'Rosalinda Abad Javier, facility administrator', group: 'wah4c', facility: 'Sample Health Center – Bagong Pag-asa, Quezon City', requestedAt: ago(4 * DAY), dueAt: ago(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Lourdes Rivera Santos', email: 'lourdes.santos@wah.com', roleId: 'encoder', facilityId: 'f-qzn' } },
  { id: 'r3', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Pharmacy for Sample Community Clinic – Poblacion, Makati', detail: 'Turn on the Pharmacy module.', requestedBy: 'Victor Samson Robles, facility administrator', group: 'wah4c', facility: 'Sample Community Clinic – Poblacion, Makati', requestedAt: ago(1 * DAY), dueAt: fromNow(2 * DAY), status: 'pending', applied: false, moduleId: 'm-pharmacy' },
  { id: 'r4', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Lito Ramos Aguilar at Sample General Hospital – San Dionisio, Parañaque', detail: 'New Physician account.', requestedBy: 'Melissa Tan Agustin, facility administrator', group: 'wah4h', facility: 'Sample General Hospital – San Dionisio, Parañaque', requestedAt: ago(2 * DAY), dueAt: fromNow(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Lito Ramos Aguilar', email: 'lito.aguilar@wah.com', roleId: 'physician', facilityId: 'f-prq' } },
  { id: 'r5', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'AI for Sample Barangay Health Station – Ermita, Manila', detail: 'Turn on the AI module.', requestedBy: 'Eduardo Pineda Soriano, facility administrator', group: 'wah4c', facility: 'Sample Barangay Health Station – Ermita, Manila', requestedAt: ago(3 * DAY), dueAt: fromNow(4 * DAY), status: 'pending', applied: false, moduleId: 'm-ai' },
  { id: 'r6', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Antonio Cruz Lacson at Sample Community Clinic – Poblacion, Makati', detail: 'Role changes from Physician to Administrator.', requestedBy: 'Victor Samson Robles, facility administrator', group: 'wah4c', facility: 'Sample Community Clinic – Poblacion, Makati', requestedAt: ago(6 * DAY), dueAt: ago(2 * DAY), status: 'pending', applied: false, userId: 'u28', newRoleId: 'administrator' },
];

const sess = (
  id: string, person: string, facility: string, group: SessionEntry['group'], app: SessionEntry['app'],
  device: string, browser: string, ip: string, startedAgo: number,
): SessionEntry => ({
  id, person, facility, group, app, device, browser, ip,
  signedInAt: ago(startedAgo), lastActiveAt: ago(Math.min(startedAgo, 8 * MIN)), status: 'active',
});

export const SESSIONS: SessionEntry[] = [
  sess('SES-8821', 'Maria Clara Reyes Dela Cruz', 'Sample Barangay Health Station – Ermita, Manila', 'wah4c', 'WAH4C', 'Windows 11 laptop', 'Chrome 124', '192.168.10.22', 380 * MIN),
  sess('SES-8820', 'Eduardo Pineda Soriano', 'Sample Barangay Health Station – Ermita, Manila', 'wah4c', 'WAHrden_Portal', 'Windows 10 desktop', 'Edge 122', '192.168.10.10', 317 * MIN),
  sess('SES-8818', 'Paolo Ramos Aquino', 'Sample Health Center – Bagong Pag-asa, Quezon City', 'wah4c', 'WAH4C', 'MacBook', 'Safari 17', '203.177.45.12', 240 * MIN),
  sess('SES-8814', 'Rhea Lim Salazar', 'Sample Community Clinic – Poblacion, Makati', 'wah4c', 'WAH4C', 'Android 14 phone', 'Chrome 123', '192.168.20.45', 212 * MIN),
  sess('SES-8810', 'Carla Mercado Dizon', 'Sample General Hospital – San Dionisio, Parañaque', 'wah4h', 'WAH4H', 'Ubuntu desktop', 'Firefox 125', '10.0.50.44', 92 * MIN),
];

const ev = (
  id: string, minutesAgo: number, severity: AuditEvent['severity'], useCase: string, action: string, actorType: AuditEvent['actorType'],
  actor: string, facility: string, group: AuditEvent['group'], outcome: AuditEvent['outcome'], detail: string, ip: string, device: string,
): AuditEvent => ({ id, at: ago(minutesAgo * MIN), severity, useCase, action, actorType, actor, facility, group, outcome, detail, ip, device });

export const AUDIT: AuditEvent[] = [
  ev('a1', 0, 'info', 'UC-ASS-03', 'Authenticate user', 'User', 'Teresa Magbanua Alcantara', 'WAHrden System', 'all', 'success', 'Signed in to the WAHrden portal.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a2', 4, 'medium', 'UC-FMG-03', 'Turned on Laboratory at Sample Health Center – Bagong Pag-asa, Quezon City', 'User', 'Teresa Magbanua Alcantara', 'Sample Health Center – Bagong Pag-asa, Quezon City', 'wah4c', 'success', 'Module activation recorded.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a3', 17, 'critical', 'UC-ASS-03', 'Sign-in refused for grace.manalo@wah.com', 'User', 'Unknown', 'Sample Health Center – Bagong Pag-asa, Quezon City', 'wah4c', 'denied', 'Three wrong passwords in a row; sign-in paused for 1 minute.', '103.25.89.41', 'Firefox / Android'),
  ev('a4', 23, 'info', 'UC-IAL-01', 'Created user ana.mae.bautista', 'User', 'admin.manila@wah.admin.com', 'Sample Barangay Health Station – Ermita, Manila', 'wah4c', 'success', 'New account created by the facility administrator.', '192.168.1.45', 'Chrome / macOS'),
  ev('a5', 34, 'high', 'UC-AGA-01', 'Changed access for the Nurse role: appointments', 'User', 'Teresa Magbanua Alcantara', 'WAHrden System', 'all', 'success', 'Reason recorded with the change.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a6', 48, 'critical', 'UC-IAL-02', 'Deactivated account mark.gonzales@wah.com', 'User', 'Teresa Magbanua Alcantara', 'Sample Community Clinic – Poblacion, Makati', 'wah4c', 'success', 'Account deactivated. Open sessions were ended.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a7', 61, 'medium', 'UC-FMG-03', 'Turned on Referrals at 10 facilities', 'User', 'Teresa Magbanua Alcantara', 'WAHrden System', 'all', 'success', 'Module change for all facilities.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a8', 80, 'low', 'UC-ASS-02', 'Recovered account access by email', 'System', 'WAHrden', 'Sample Community Clinic – Poblacion, Makati', 'wah4c', 'success', 'A recovery link was sent to the registered recovery email.', '10.0.0.1', 'System'),
  ev('a9', 104, 'medium', 'UC-OSO-02', 'Generated the operational report for November', 'User', 'Teresa Magbanua Alcantara', 'WAHrden System', 'all', 'success', 'Report generated.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a10', 122, 'high', 'UC-IAL-02', 'Deactivated account temp.user@wah.com', 'User', 'admin.paranaque@wah.admin.com', 'Sample General Hospital – San Dionisio, Parañaque', 'wah4h', 'success', 'Temporary account deactivated.', '192.168.10.10', 'Edge / Windows 10'),
  ev('a11', 152, 'info', 'UC-OSO-01', 'Review audit log', 'User', 'Teresa Magbanua Alcantara', 'WAHrden System', 'all', 'success', 'Audit log opened by the administrator.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a12', 170, 'critical', 'UC-ASS-03', 'Sign-in refused for rafael.cortez@wah.com', 'User', 'Unknown', 'Sample General Hospital – San Dionisio, Parañaque', 'wah4h', 'denied', 'Three wrong passwords in a row; sign-in paused for 1 minute.', '45.32.11.98', 'Chrome / Android'),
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

/**
 * The prototype's facility registry. Facilities onboarded or edited in the browser are written here, by id, so every screen that reads FACILITIES
 * sees them. Writing the same facility twice gives the same result, which keeps the store's reducer safe to run twice.
 */
/** Replaces every facility at once. The API mode uses this to swap the prototype facilities for the real ones (and to clear them on sign-out). */
export function replaceFacilities(list: Facility[]): void {
  FACILITIES.splice(0, FACILITIES.length, ...list);
}

/** A fresh copy of the made-up facilities, taken before any real ones replace them. Used by the sample data accounts. */
const SAMPLE_FACILITIES: Facility[] = structuredClone(FACILITIES);
export function sampleFacilities(): Facility[] { return structuredClone(SAMPLE_FACILITIES); }

export function upsertFacility(f: Facility): void {
  const i = FACILITIES.findIndex((x) => x.id === f.id);
  if (i === -1) FACILITIES.push(f); else FACILITIES[i] = f;
}
