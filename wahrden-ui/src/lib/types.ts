export type GroupId = 'wah4c' | 'wah4h' | 'wah4pce';
export type Scope = 'all' | GroupId;

export interface Group {
  id: GroupId;
  name: string;
  system: string;
  summary: string;
  mark: string;
}

export type AccessStatus = 'active' | 'pending' | 'suspended' | 'ended';

export interface Facility {
  id: string;
  name: string;
  group: GroupId;
}

export interface Role {
  id: string;
  name: string;
  summary: string;
  groups: GroupId[];
}

export interface UserAccount {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  roleId: string;
  facilityId: string;
  group: GroupId;
  status: AccessStatus;
  lastActive: string;
}

export type ModuleState = 'on' | 'not-on' | 'requested';

export interface ModuleEntry {
  id: string;
  group: GroupId;
  name: string;
  summary: string;
  state: ModuleState;
  facilities: number;
  owner: string;
}

export type RequestKind = 'role' | 'onboarding' | 'module' | 'data-sharing';
export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface ChangeRequest {
  id: string;
  kind: RequestKind;
  title: string;
  subject: string;
  detail: string;
  group: GroupId;
  facility: string;
  requestedAt: string;
  dueAt: string;
  status: RequestStatus;
  decidedAt?: string;
  decidedBy?: string;
  reason?: string;
  moduleId?: string;
  userId?: string;
  newRoleId?: string;
  consentSigned?: boolean;
  approver?: string;
}

export interface SessionEntry {
  id: string;
  device: string;
  person: string;
  facility: string;
  group: GroupId;
  signedInAt: string;
  lastActiveAt: string;
  status: 'active' | 'ended';
}

export interface AuditEvent {
  id: string;
  action: string;
  person: string;
  facility: string;
  group: GroupId;
  at: string;
  result: 'authorized' | 'denied';
  detail?: string;
}

export type TxnStatus = 'success' | 'pending' | 'transforming' | 'quarantined' | 'failed';

export interface Transaction {
  id: string;
  direction: string;
  formats: string;
  at: string;
  status: TxnStatus;
}

export interface PermissionGroup {
  id: string;
  name: string;
  group: GroupId;
  actions: { id: string; label: string }[];
}
