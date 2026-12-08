// Vocabulary follows WAHrden v10.4: WAHrden_Schema_v10.4.sql and WAHrden_Audit_MongoDB_v10.4.js
// (see WAHrden_v10.4_Final_Deliverables/04_ERD_and_Database). Values are lower-cased ids; labels live in the components.

/** Groups with a user-facing portal. WAH4PCE works through the backend only, so it is not a group here. */
export type GroupId = 'wah4c' | 'wah4h';
export type Scope = 'all' | GroupId;

export interface Group {
  id: GroupId;
  name: string;
  system: string;
  summary: string;
  mark: string;
}

/** users.account_status. Inactive alone does not deny access; Deactivated does and invalidates sessions (Team Decision 7). */
/** Pending Activation is new in UCDFD v10.7: a created account stays there until the person uses their activation link and sets a password. */
export type AccountStatus = 'pending' | 'active' | 'inactive' | 'deactivated';

/** Whether the one-time activation link reached the person's personal email. A failure is recorded and reported; the account stays Pending Activation. */
export type ActivationEmail = 'sent' | 'failed';

/** Facilities that belong to one WAH group; ecosystem-wide records use 'all'. */
export type EventGroup = GroupId | 'all';

/** The five facility types the client named (questionnaire Section 13). The client head office is not a client facility type. */
export type FacilityType =
  | 'Rural Health Unit'
  | 'Private YAKAP facility'
  | 'OPD Hospital with YAKAP'
  | 'Private facility with MCP'
  | 'Private facility with ABTC';

/** Documents the client requires when a facility is onboarded (Section 2). Only whether each is on file is shown; the Cipherkey value is never displayed. */
export interface FacilityDocuments {
  cipherkey: boolean;
  moa: boolean;
  moaAnnexes: boolean;
  nda: boolean;
}

export interface Facility {
  id: string;
  name: string;
  group: GroupId;
  type: FacilityType | 'Client head office';
  street: string;
  region: string;
  /** Facilities are organised Region, Province, Municipality (client answer). */
  province: string;
  /** The municipality or city. */
  city: string;
  barangay: string;
  postalCode: string;
  phone: string;
  email: string;
  contactPerson: string;
  /** A facility may have several administrators, and one administrator may manage several facilities (Section 6). */
  admins: string[];
  /** DOH facility code, required at onboarding. */
  dohCode: string;
  philhealthAccreditation: string;
  documents: FacilityDocuments;
  active: boolean;
}

/** roles.role_scope: Central_Admin, Facility_Admin, Service_User. */
export type RoleScope = 'central' | 'facility' | 'service';

export interface Role {
  id: string;
  name: string;
  scope: RoleScope;
  summary: string;
  groups: GroupId[];
  /** Who holds this role at the client, in the client's words (follow-up answer, item 2). */
  holders: string[];
  /** The closest role name in each app, from the WAH4C prototype and the WAH4H v2 use cases. To be confirmed with those teams. */
  appRoles: { wah4c: string; wah4h: string };
}

/** What a role may open and do, in the client's own words (Section 7). The client called this matrix an example, so it is display-only. */
export interface RoleAccess {
  modules: string[];
  functions: string[];
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  /** users.registered_recovery_email is nullable; used by UC-ASS-02 Recover Account Access. */
  recoveryEmail: string | null;
  /** A person can hold several roles at one facility (WAH4C already works this way). The first is the main role. */
  roleIds: string[];
  facilityId: string;
  group: GroupId;
  status: AccountStatus;
  lastActive: string;
  /** Fields from the client's user creation form. Only set for accounts created in this prototype. */
  designation?: string;
  employer?: string;
  phone?: string;
  suffix?: string;
  preferredName?: string;
  employeeId?: string;
  employmentStatus?: string;
  /** Only for accounts in Pending Activation. */
  activation?: ActivationEmail;
  /** One account can have access at more than one facility (UCDFD v10.7). facilityId and roleIds above are the first facility; these are the others. */
  extraAccess?: FacilityAccess[];
}

/** A person's role or roles at one facility. */
export interface FacilityAccess { facilityId: string; roleIds: string[] }

/** The client's user creation form (questionnaire follow-up, item 6). The password is never kept. */
export interface CreateUserInput {
  lastName: string;
  firstName: string;
  middleName: string;
  /** Required by the client's data list; "None" when the person has no suffix. */
  suffix: string;
  /** Optional. */
  preferredName: string;
  employeeId: string;
  employmentStatus: string;
  sex: string;
  birthday: string;
  email: string;
  phone: string;
  designation: string;
  employer: string;
  region: string;
  province: string;
  municipality: string;
  facilityId: string;
  roleId: string;
  dps: boolean;
  tac: boolean;
}

/** facility_module_availabilities.availability_status: Enabled, Disabled, Config_Failed. */
export type ModuleState = 'on' | 'not-on' | 'config-failed';

export interface ModuleEntry {
  id: string;
  name: string;
  summary: string;
  state: ModuleState;
  /** Facilities that have it available. */
  facilities: number;
}

/** governance_requests.request_category. */
export type RequestCategory = 'FACILITY_USER_ONBOARDING' | 'FACILITY_USER_ACCESS_CHANGE' | 'FACILITY_MODULE_CHANGE';
/** governance_requests.request_status: Pending, Approved, Modified_and_Approved, Rejected. */
export type RequestStatus = 'pending' | 'approved' | 'modified' | 'rejected';

export interface NewUserDraft {
  name: string;
  email: string;
  roleId: string;
  facilityId: string;
}

export interface ChangeRequest {
  id: string;
  category: RequestCategory;
  title: string;
  subject: string;
  detail: string;
  requestedBy: string;
  group: EventGroup;
  facility: string;
  /** governance_requests.submitted_at */
  requestedAt: string;
  /** UI placeholder only: v10.4 defines no due date or SLA for requests. */
  dueAt: string;
  status: RequestStatus;
  reviewedAt?: string;
  reviewedBy?: string;
  /** Required for Modified_and_Approved and Rejected (chk_gr_reason_required). */
  reason?: string;
  /** Approval is not execution (Team Decision 5): the change is applied separately. */
  applied: boolean;
  appliedAt?: string;
  userId?: string;
  newRoleId?: string;
  moduleId?: string;
  newUser?: NewUserDraft;
}

/** user_sessions.wah_service_app. */
export type ServiceApp = 'WAH4C' | 'WAH4H' | 'WAH4PCE' | 'WAHrden_Portal';
/** user_sessions.session_status: Active, Terminated, Expired, Invalidated_By_Deactivation. */
export type SessionStatus = 'active' | 'terminated' | 'expired' | 'invalidated';

/** The fields the client asked to see when reviewing sessions (Section 16): user, facility, service, login time, last activity, status, device, browser, IP. */
export interface SessionEntry {
  id: string;
  person: string;
  facility: string;
  group: EventGroup;
  app: ServiceApp;
  signedInAt: string;
  lastActiveAt: string;
  status: SessionStatus;
  device: string;
  browser: string;
  ip: string;
}

export type AuditActorType = 'User' | 'External_Service' | 'System';
/** audit_logs.outcome: Success, Denied, Failure. */
export type AuditOutcome = 'success' | 'denied' | 'failure';

export type AuditSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface AuditEvent {
  id: string;
  severity: AuditSeverity;
  ip: string;
  device: string;
  /** audit_logs.use_case_code, for example UC-AGA-02. */
  useCase: string;
  action: string;
  actorType: AuditActorType;
  /** Display name of the actor (a user, a WAH service, or WAHrden itself). */
  actor: string;
  facility: string;
  group: EventGroup;
  at: string;
  outcome: AuditOutcome;
  detail?: string;
}

