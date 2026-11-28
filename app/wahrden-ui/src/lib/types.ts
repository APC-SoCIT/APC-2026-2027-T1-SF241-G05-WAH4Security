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
export type AccountStatus = 'active' | 'inactive' | 'deactivated';

/** Facilities that belong to one WAH group; ecosystem-wide records use 'all'. */
export type EventGroup = GroupId | 'all';

export interface Facility {
  id: string;
  /** Wireframe registry code, for example FAC-001. */
  code: string;
  name: string;
  group: GroupId;
  type: string;
  region: string;
  admin: string;
  users: number;
  modules: number;
  active: boolean;
  /** Wireframe compliance score, 0 to 100. Sample data. */
  compliance: number;
}

/** roles.role_scope: Central_Admin, Facility_Admin, Service_User. */
export type RoleScope = 'central' | 'facility' | 'service';

export interface Role {
  id: string;
  name: string;
  scope: RoleScope;
  summary: string;
  groups: GroupId[];
  /** Hierarchy level in the wireframe: 1 is the top. */
  level: number;
  /** Number of people holding this role across WAH (sample figure from the wireframe). */
  population: number;
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  /** users.registered_recovery_email is nullable; used by UC-ASS-02 Recover Account Access. */
  recoveryEmail: string | null;
  roleId: string;
  facilityId: string;
  group: GroupId;
  status: AccountStatus;
  lastActive: string;
  mfa: boolean;
  modules: string[];
}

/** facility_module_availabilities.availability_status: Enabled, Disabled, Config_Failed. */
export type ModuleState = 'on' | 'not-on' | 'config-failed';

export type ModuleHealth = 'operational' | 'degraded';
export type ModuleCategory = 'clinical' | 'operational' | 'analytics' | 'infrastructure';

export interface ModuleEntry {
  id: string;
  name: string;
  summary: string;
  state: ModuleState;
  health: ModuleHealth;
  category: ModuleCategory;
  /** Critical modules cannot be turned off. */
  critical: boolean;
  version: string;
  updated: string;
  /** Facilities that have it on (sample figure). */
  facilities: number;
  /** Share of facilities using it, 0 to 100 (sample figure). */
  usage: number;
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

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export interface SessionEntry {
  id: string;
  device: string;
  person: string;
  role: string;
  facility: string;
  group: EventGroup;
  location: string;
  ip: string;
  risk: RiskLevel;
  duration: string;
  app: ServiceApp;
  signedInAt: string;
  lastActiveAt: string;
  status: SessionStatus;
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

