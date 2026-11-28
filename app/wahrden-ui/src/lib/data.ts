// DEMO DATA ONLY. Content comes from the "Midterm Wireframe" (Figma Make): its facilities, people, roles, modules,
// sessions and audit rows are sample records, not real data. Times are relative to "now" so the prototype looks live.
// Replace with the WAH4Security API when it exists. Account statuses and request rules follow WAHrden v10.4.
import type {
  AuditEvent, ChangeRequest, Facility, Group, ModuleEntry, Role, SessionEntry, UserAccount,
} from './types';

const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const ago = (ms: number): string => new Date(NOW - ms).toISOString();
export const fromNow = (ms: number): string => new Date(NOW + ms).toISOString();

export const GROUPS: Group[] = [
  { id: 'wah4c', name: 'WAH4Clinic', system: 'WAHgyu', summary: 'Rural health units and health centers', mark: 'WC' },
  { id: 'wah4h', name: 'WAH4Hospital', system: 'WAHter', summary: 'City, provincial and government hospitals', mark: 'WH' },
];

export const FACILITIES: Facility[] = [
  { id: 'f-qc', code: 'FAC-001', name: 'Quezon City Health Department', group: 'wah4h', type: 'Government Hospital', region: 'NCR', admin: 'Admin Luz Dela Cruz', users: 284, modules: 9, active: true, compliance: 98 },
  { id: 'f-marikina', code: 'FAC-002', name: 'Marikina Medical Center', group: 'wah4h', type: 'City Hospital', region: 'NCR', admin: 'Dr. Fe Soriano', users: 187, modules: 7, active: true, compliance: 94 },
  { id: 'f-sanjose', code: 'FAC-003', name: 'San Jose Rural Health Unit', group: 'wah4c', type: 'RHU', region: 'Region III', admin: 'Nurse Carla Mana', users: 32, modules: 5, active: true, compliance: 88 },
  { id: 'f-rizal', code: 'FAC-004', name: 'Rizal Provincial Hospital', group: 'wah4h', type: 'Provincial Hospital', region: 'Region IV-A', admin: 'Dr. Mark Reyes', users: 156, modules: 8, active: true, compliance: 91 },
  { id: 'f-pasig', code: 'FAC-005', name: 'Pasig Valley Hospital', group: 'wah4h', type: 'City Hospital', region: 'NCR', admin: 'Admin Gloria Santos', users: 203, modules: 6, active: true, compliance: 95 },
  { id: 'f-taguig', code: 'FAC-006', name: 'Taguig Health Center', group: 'wah4c', type: 'Health Center', region: 'NCR', admin: 'Nurse Pia Lim', users: 48, modules: 4, active: true, compliance: 82 },
  { id: 'f-nueva', code: 'FAC-007', name: 'Nueva Ecija Provincial Hospital', group: 'wah4h', type: 'Provincial Hospital', region: 'Region III', admin: 'Dr. Ben Castro', users: 231, modules: 8, active: true, compliance: 89 },
  { id: 'f-bataan', code: 'FAC-008', name: 'Bataan General Hospital', group: 'wah4h', type: 'Government Hospital', region: 'Region III', admin: 'Admin Susan Tan', users: 119, modules: 6, active: false, compliance: 76 },
  { id: 'f-central', code: 'WAH-HQ', name: 'WAH Central Office', group: 'wah4c', type: 'Central office', region: 'NCR', admin: 'Super Administrator', users: 3, modules: 11, active: true, compliance: 100 },
];

export const ROLES: Role[] = [
  { id: 'super-admin', name: 'WAH Super Admin', scope: 'central', summary: 'Full ecosystem governance.', groups: ['wah4c', 'wah4h'], level: 1, population: 3 },
  { id: 'facility-admin', name: 'Facility Admin', scope: 'facility', summary: 'Facility-scoped management.', groups: ['wah4c', 'wah4h'], level: 2, population: 63 },
  { id: 'doctor', name: 'Doctor', scope: 'service', summary: 'Clinical operations access.', groups: ['wah4c', 'wah4h'], level: 3, population: 1284 },
  { id: 'nurse', name: 'Nurse', scope: 'service', summary: 'Patient care support.', groups: ['wah4c', 'wah4h'], level: 3, population: 2140 },
  { id: 'staff', name: 'Staff', scope: 'service', summary: 'Administrative functions.', groups: ['wah4c', 'wah4h'], level: 3, population: 891 },
  { id: 'auditor', name: 'Auditor', scope: 'central', summary: 'Read-only compliance access.', groups: ['wah4c', 'wah4h'], level: 4, population: 24 },
];

/** The eight actions in the wireframe's permission grid. */
export const PERMISSION_ACTIONS = ['Create', 'Read', 'Update', 'Delete', 'Approve', 'Manage', 'Monitor', 'Export'] as const;

export const ROLE_PERMISSIONS: Record<string, string[]> = {
  'super-admin': ['Create', 'Read', 'Update', 'Delete', 'Approve', 'Manage', 'Monitor', 'Export'],
  'facility-admin': ['Create', 'Read', 'Update', 'Approve', 'Manage', 'Monitor', 'Export'],
  doctor: ['Create', 'Read', 'Update', 'Approve'],
  nurse: ['Read', 'Update'],
  staff: ['Read'],
  auditor: ['Read', 'Monitor', 'Export'],
};

export const USERS: UserAccount[] = [
  { id: 'u1', name: 'Dr. Maria Santos', email: 'm.santos@qdh.gov.ph', recoveryEmail: 'maria.santos@personal.example', roleId: 'doctor', facilityId: 'f-qc', group: 'wah4h', status: 'active', lastActive: ago(10 * MIN), mfa: true, modules: ['EMR', 'Consult', 'Scheduling'] },
  { id: 'u2', name: 'Nurse Ana Reyes', email: 'a.reyes@mmc.gov.ph', recoveryEmail: 'ana.reyes@personal.example', roleId: 'nurse', facilityId: 'f-marikina', group: 'wah4h', status: 'active', lastActive: ago(2 * HOUR), mfa: true, modules: ['Patient Reg', 'Pharmacy'] },
  { id: 'u3', name: 'Dr. Jose Cruz', email: 'j.cruz@rhu-sanjose.ph', recoveryEmail: null, roleId: 'doctor', facilityId: 'f-sanjose', group: 'wah4c', status: 'active', lastActive: ago(20 * HOUR), mfa: false, modules: ['EMR', 'Consult', 'Reporting'] },
  { id: 'u4', name: 'Admin Luz Dela Cruz', email: 'l.delacruz@qdh.gov.ph', recoveryEmail: 'luz.delacruz@personal.example', roleId: 'facility-admin', facilityId: 'f-qc', group: 'wah4h', status: 'active', lastActive: ago(5 * HOUR), mfa: true, modules: ['All'] },
  { id: 'u5', name: 'Daniel Santos', email: 'd.santos@rizal.doh.gov.ph', recoveryEmail: null, roleId: 'staff', facilityId: 'f-rizal', group: 'wah4h', status: 'deactivated', lastActive: ago(2 * DAY), mfa: false, modules: ['Patient Reg'] },
  { id: 'u6', name: 'Dr. Carmen Villanueva', email: 'c.villanueva@pvh.gov.ph', recoveryEmail: 'carmen.v@personal.example', roleId: 'doctor', facilityId: 'f-pasig', group: 'wah4h', status: 'inactive', lastActive: ago(12 * DAY), mfa: true, modules: ['EMR', 'Scheduling'] },
  { id: 'u7', name: 'Nurse Pedro Bautista', email: 'p.bautista@mmc.gov.ph', recoveryEmail: 'pedro.b@personal.example', roleId: 'nurse', facilityId: 'f-marikina', group: 'wah4h', status: 'active', lastActive: ago(35 * MIN), mfa: true, modules: ['Patient Reg', 'Consult'] },
  { id: 'u8', name: 'Dr. Ramon Garcia', email: 'r.garcia@taguig.doh.ph', recoveryEmail: 'ramon.garcia@personal.example', roleId: 'doctor', facilityId: 'f-taguig', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR), mfa: false, modules: ['EMR', 'Consult', 'Pharmacy'] },
  { id: 'u9', name: 'Super Administrator', email: 'admin@wah.gov.ph', recoveryEmail: 'admin.recovery@wah.gov.ph', roleId: 'super-admin', facilityId: 'f-central', group: 'wah4c', status: 'active', lastActive: ago(1 * MIN), mfa: true, modules: ['All'] },
  { id: 'u10', name: 'Rafael Mendoza', email: 'r.mendoza@wah.gov.ph', recoveryEmail: 'rafael.m@personal.example', roleId: 'super-admin', facilityId: 'f-central', group: 'wah4c', status: 'active', lastActive: ago(3 * HOUR), mfa: true, modules: ['All'] },
];

const mod = (
  id: string, name: string, summary: string, category: ModuleEntry['category'], critical: boolean, health: ModuleEntry['health'],
  facilities: number, usage: number, version: string, updated: string,
): ModuleEntry => ({ id, name, summary, category, critical, health, facilities, usage, version, updated, state: 'on' });

export const MODULES: ModuleEntry[] = [
  mod('m-emr', 'Electronic Medical Records', 'Core clinical record management.', 'clinical', true, 'operational', 54, 87, 'v4.2.1', '2025-06-01'),
  mod('m-reg', 'Patient Registration', 'Patient intake and demographic management.', 'clinical', true, 'operational', 61, 94, 'v3.8.0', '2025-05-28'),
  mod('m-consult', 'Consultation', 'Doctor-patient encounter recording.', 'clinical', false, 'operational', 48, 78, 'v2.5.3', '2025-06-03'),
  mod('m-sched', 'Scheduling', 'Appointment and resource scheduling.', 'operational', false, 'operational', 42, 71, 'v2.1.0', '2025-05-20'),
  mod('m-pharmacy', 'Pharmacy', 'Drug dispensing and inventory control.', 'clinical', false, 'degraded', 38, 65, 'v1.9.2', '2025-06-05'),
  mod('m-inventory', 'Inventory', 'Medical supplies management.', 'operational', false, 'operational', 45, 72, 'v1.4.1', '2025-05-15'),
  mod('m-reporting', 'Reporting', 'Health metrics and facility reports.', 'analytics', false, 'operational', 35, 52, 'v3.0.0', '2025-06-07'),
  mod('m-notify', 'Notifications', 'Alerts and messaging system.', 'infrastructure', true, 'operational', 58, 89, 'v2.2.0', '2025-06-02'),
  mod('m-analytics', 'Analytics', 'Data intelligence and dashboards.', 'analytics', false, 'operational', 29, 48, 'v1.6.0', '2025-06-06'),
  mod('m-audit', 'Audit Logging', 'Compliance audit trail engine.', 'infrastructure', true, 'operational', 63, 100, 'v4.0.1', '2025-06-09'),
  mod('m-identity', 'Identity Services', 'SSO, authentication and access control.', 'infrastructure', true, 'operational', 63, 100, 'v5.1.0', '2025-06-09'),
];

/** Facility names used in the activation matrix (first six wireframe facilities). */
export const MATRIX_FACILITIES = ['f-qc', 'f-marikina', 'f-sanjose', 'f-rizal', 'f-pasig', 'f-nueva'];

export const REQUESTS: ChangeRequest[] = [
  { id: 'r1', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Nurse Ana Reyes at Marikina Medical Center', detail: 'Role changes from Nurse to Staff.', requestedBy: 'Dr. Fe Soriano, facility administrator', group: 'wah4h', facility: 'Marikina Medical Center', requestedAt: ago(5 * DAY + 2 * HOUR), dueAt: ago(3 * DAY), status: 'pending', applied: false, userId: 'u2', newRoleId: 'staff' },
  { id: 'r2', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Joy dela Peña at San Jose Rural Health Unit', detail: 'New Staff account.', requestedBy: 'Nurse Carla Mana, facility administrator', group: 'wah4c', facility: 'San Jose Rural Health Unit', requestedAt: ago(4 * DAY), dueAt: ago(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Joy dela Peña', email: 'j.delapena@rhu-sanjose.ph', roleId: 'staff', facilityId: 'f-sanjose' } },
  { id: 'r3', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Analytics for Taguig Health Center', detail: 'Turn on the Analytics module.', requestedBy: 'Nurse Pia Lim, facility administrator', group: 'wah4c', facility: 'Taguig Health Center', requestedAt: ago(1 * DAY), dueAt: fromNow(2 * DAY), status: 'pending', applied: false, moduleId: 'm-analytics' },
  { id: 'r4', category: 'FACILITY_USER_ONBOARDING', title: 'Facility user onboarding', subject: 'Dr. Lito Ramos at Nueva Ecija Provincial Hospital', detail: 'New Doctor account.', requestedBy: 'Dr. Ben Castro, facility administrator', group: 'wah4h', facility: 'Nueva Ecija Provincial Hospital', requestedAt: ago(2 * DAY), dueAt: fromNow(1 * DAY), status: 'pending', applied: false, newUser: { name: 'Dr. Lito Ramos', email: 'l.ramos@neph.gov.ph', roleId: 'doctor', facilityId: 'f-nueva' } },
  { id: 'r5', category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: 'Reporting for Rizal Provincial Hospital', detail: 'Turn on the Reporting module.', requestedBy: 'Dr. Mark Reyes, facility administrator', group: 'wah4h', facility: 'Rizal Provincial Hospital', requestedAt: ago(3 * DAY), dueAt: fromNow(4 * DAY), status: 'pending', applied: false, moduleId: 'm-reporting' },
  { id: 'r6', category: 'FACILITY_USER_ACCESS_CHANGE', title: 'Facility user access change', subject: 'Dr. Ramon Garcia at Taguig Health Center', detail: 'Role changes from Doctor to Facility Admin.', requestedBy: 'Nurse Pia Lim, facility administrator', group: 'wah4c', facility: 'Taguig Health Center', requestedAt: ago(6 * DAY), dueAt: ago(2 * DAY), status: 'pending', applied: false, userId: 'u8', newRoleId: 'facility-admin' },
];

const sess = (
  id: string, person: string, role: string, facility: string, group: SessionEntry['group'], app: SessionEntry['app'],
  device: string, location: string, ip: string, risk: SessionEntry['risk'], duration: string, startedAgo: number,
): SessionEntry => ({
  id, person, role, facility, group, app, device, location, ip, risk, duration,
  signedInAt: ago(startedAgo), lastActiveAt: ago(Math.min(startedAgo, 8 * MIN)), status: 'active',
});

export const SESSIONS: SessionEntry[] = [
  sess('SES-8821', 'Dr. Maria Santos', 'Doctor', 'Quezon City Health Department', 'wah4h', 'WAH4H', 'Chrome 124 / Windows 11', 'Quezon City, NCR', '192.168.10.22', 'low', '6h 20m', 380 * MIN),
  sess('SES-8820', 'Admin Luz Dela Cruz', 'Facility Admin', 'Quezon City Health Department', 'wah4h', 'WAHrden_Portal', 'Edge 122 / Windows 10', 'Quezon City, NCR', '192.168.10.10', 'low', '5h 17m', 317 * MIN),
  sess('SES-8818', 'Dr. Jose Cruz', 'Doctor', 'San Jose Rural Health Unit', 'wah4c', 'WAH4C', 'Safari / macOS Sequoia', 'Cabiao, Nueva Ecija', '203.177.45.12', 'low', '4h 00m', 240 * MIN),
  sess('SES-8815', 'Unknown session', 'No role', 'Rizal Provincial Hospital', 'wah4h', 'WAHrden_Portal', 'Python 3 / Linux', 'Unknown, VPN detected', '103.25.89.41', 'critical', '22m', 22 * MIN),
  sess('SES-8814', 'Nurse Ana Reyes', 'Nurse', 'Marikina Medical Center', 'wah4h', 'WAH4H', 'Chrome 123 / Android 14', 'Marikina City, NCR', '192.168.20.45', 'medium', '3h 32m', 212 * MIN),
  sess('SES-8810', 'Dr. Ramon Garcia', 'Doctor', 'Taguig Health Center', 'wah4c', 'WAH4C', 'Firefox 125 / Ubuntu', 'Taguig City, NCR', '10.0.50.44', 'low', '1h 32m', 92 * MIN),
];

const ev = (
  id: string, minutesAgo: number, severity: AuditEvent['severity'], useCase: string, action: string, actorType: AuditEvent['actorType'],
  actor: string, facility: string, group: AuditEvent['group'], outcome: AuditEvent['outcome'], detail: string, ip: string, device: string,
): AuditEvent => ({ id, at: ago(minutesAgo * MIN), severity, useCase, action, actorType, actor, facility, group, outcome, detail, ip, device });

export const AUDIT: AuditEvent[] = [
  ev('a1', 0, 'info', 'UC-AGA-02', 'Assigned Facility Admin to QC Health Dept', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Facility Admin assigned to Quezon City Health Department.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a2', 4, 'medium', 'UC-FMG-03', 'Activated module WAH4Clinic at San Jose RHU', 'User', 'Super Administrator', 'San Jose Rural Health Unit', 'wah4c', 'success', 'Module activation recorded.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a3', 17, 'critical', 'UC-ASS-03', 'Sign-in refused for d.santos@rizal.doh.gov.ph', 'User', 'Unknown', 'Rizal Provincial Hospital', 'wah4h', 'denied', 'Repeated failed sign-in from an unrecognised device.', '103.25.89.41', 'Firefox / Android'),
  ev('a4', 23, 'info', 'UC-IAL-01', 'Created user p.bautista', 'User', 'fa.reyes@mmc.gov.ph', 'Marikina Medical Center', 'wah4h', 'success', 'New account created by the facility administrator.', '192.168.1.45', 'Chrome / macOS'),
  ev('a5', 34, 'high', 'UC-AGA-01', 'Changed role permissions: Senior Nurse gains Approve', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Reason recorded with the change.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a6', 48, 'critical', 'UC-IAL-02', 'Deactivated account d.santos@rizal.doh.gov.ph', 'System', 'WAHrden security policy', 'WAHrden System', 'all', 'success', 'Account deactivated after repeated failed sign-ins. Sessions were ended.', '10.0.0.1', 'System'),
  ev('a7', 61, 'medium', 'UC-FMG-03', 'Assigned Analytics to 8 facilities', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Bulk module assignment.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a8', 80, 'low', 'UC-ASS-01', 'Required 12 users to change their password', 'System', 'WAHrden security policy', 'WAHrden System', 'all', 'success', 'Users must set a new password at next sign-in.', '10.0.0.1', 'System'),
  ev('a9', 104, 'medium', 'UC-OSO-02', 'Generated the Patient Report for June', 'User', 'm.santos@qdh.gov.ph', 'Quezon City Health Department', 'wah4h', 'success', 'Export recorded.', '192.168.10.22', 'Chrome / Windows 11'),
  ev('a10', 122, 'high', 'UC-IAL-02', 'Deactivated account temp.user@qdh.gov.ph', 'User', 'fa.delacruz@qdh.gov.ph', 'Quezon City Health Department', 'wah4h', 'success', 'Temporary account deactivated.', '192.168.10.10', 'Edge / Windows 10'),
  ev('a11', 152, 'info', 'UC-OSO-01', 'Reviewed the operational overview', 'User', 'Super Administrator', 'WAHrden System', 'all', 'success', 'Overview opened by the administrator.', '10.0.1.1', 'Chrome / Windows 10'),
  ev('a12', 170, 'critical', 'UC-ASS-03', 'Sign-in refused for c.villanueva@pvh.gov.ph', 'User', 'Unknown', 'Pasig Valley Hospital', 'wah4h', 'denied', 'Repeated failed sign-in from an unrecognised device.', '45.32.11.98', 'Chrome / Android'),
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
