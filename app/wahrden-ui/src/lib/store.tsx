import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';
import { apiConfigured } from './api';
import { AUDIT, FACILITIES, MODULES, TYPE_MODULES, upsertFacility, REQUESTS, SESSIONS, USERS, ago, facilityName, roleNames } from './data';
import { activationResult, hasAccessAt } from './onboarding';
import { atFacility } from './ownFacility';
import type {
  AuditActorType, AuditEvent, AuditSeverity, ChangeRequest, CreateUserInput, EventGroup, Facility, ModuleEntry, Scope, SessionEntry, UserAccount,
} from './types';

/** The signed-in person. Scope follows the account: the Super Admin role (Supervisory in the client's questionnaire) sees every system; Administrators see their own. */
export interface Me { name: string; role: string; roleIds: string[]; email: string; canSwitchScope: boolean }
export const DEFAULT_ME: Me = { name: 'Super Administrator', role: 'Super Admin', roleIds: ['supervisory'], email: 'admin@wah.gov.ph', canSwitchScope: true };

interface State {
  /** True while browsing made-up sample data instead of the server (chosen on the sign-in page). */
  sample: boolean;
  signedIn: boolean;
  me: Me;
  scope: Scope;
  users: UserAccount[];
  modules: ModuleEntry[];
  requests: ChangeRequest[];
  sessions: SessionEntry[];
  audit: AuditEvent[];
  /** API mode: where the next, older page of audit records starts (null when there is none). */
  auditCursor: string | null;
  /** Goes up when a facility is added or edited, so screens that list facilities refresh. */
  facilityRev: number;
  lastUpdated: string;
}

type Action =
  | { type: 'signIn'; scope: Scope; me: Me; users?: UserAccount[]; sessions?: SessionEntry[]; audit?: AuditEvent[]; auditCursor?: string | null; modules?: ModuleEntry[] }
  | { type: 'loadActivity'; sessions?: SessionEntry[]; audit?: AuditEvent[]; auditCursor?: string | null; modules?: ModuleEntry[] }
  | { type: 'appendAudit'; audit: AuditEvent[]; auditCursor: string | null }
  | { type: 'signInSample'; scope: Scope; me: Me }
  | { type: 'loadUsers'; users: UserAccount[] }
  | { type: 'signOut' }
  | { type: 'setScope'; scope: Scope }
  | { type: 'refresh' }
  | { type: 'decide'; id: string; decision: 'approved' | 'modified' | 'rejected'; reason: string }
  | { type: 'applyRequest'; id: string }
  | { type: 'requestModule'; moduleId: string; reason: string }
  | { type: 'cancelModuleRequest'; moduleId: string }
  | { type: 'retryModuleSetup'; moduleId: string }
  | { type: 'createFacility'; facility: Facility }
  | { type: 'updateFacility'; facility: Facility }
  | { type: 'createUser'; input: CreateUserInput }
  | { type: 'batchOnboard'; facilityId: string; rows: CreateUserInput[] }
  | { type: 'updateUser'; userId: string; roleIds: string[]; facilityId: string; reason: string }
  | { type: 'resendActivation'; userId: string }
  | { type: 'setUserStatus'; userId: string; status: 'active' | 'deactivated'; reason: string }
  | { type: 'endSession'; id: string }
  | { type: 'turnModuleOff'; moduleId: string; reason: string };

const initial: State = {
  signedIn: false,
  sample: false,
  me: DEFAULT_ME,
  scope: 'all',
  // With the API connected, the lists start empty and are filled from the server after sign-in. Modules, requests, sessions and
  // the audit log are not connected yet, so they stay empty rather than show prototype records beside real people.
  users: apiConfigured ? [] : USERS,
  modules: apiConfigured ? [] : MODULES,
  requests: apiConfigured ? [] : REQUESTS,
  sessions: apiConfigured ? [] : SESSIONS,
  audit: apiConfigured ? [] : AUDIT,
  auditCursor: null,
  lastUpdated: ago(0),
  facilityRev: 0,
};

let counter = 100;
const nextId = (prefix: string): string => `${prefix}${++counter}`;

function logEvent(
  state: State, useCase: string, action: string, group: EventGroup, facility: string,
  detail?: string, outcome: AuditEvent['outcome'] = 'success', actorType: AuditActorType = 'User', actor: string = state.me.name,
  severity: AuditSeverity = 'info',
): AuditEvent[] {
  const event: AuditEvent = {
    id: nextId('a'), useCase, action, actorType, actor, facility, group, at: new Date().toISOString(), outcome, detail,
    severity, ip: '10.0.1.1', device: 'This browser',
  };
  return [event, ...state.audit];
}

/**
 * Onboard one person at one facility (UC-AGA-09). If the personal email already has an account it is reused and given access at this facility
 * (alternative flow AF-01). If that person already has access here nothing is done (exception EF-03). Otherwise a new account starts as Pending Activation.
 */
function onboardPerson(users: UserAccount[], i: CreateUserInput):
  { users: UserAccount[]; outcome: 'created' | 'reused' | 'blocked'; name: string; activation?: 'sent' | 'failed' } {
  const facility = FACILITIES.find((f) => f.id === i.facilityId);
  const email = i.email.trim().toLowerCase();
  const existing = users.find((u) => u.email.toLowerCase() === email);
  if (!facility) return { users, outcome: 'blocked', name: '' };
  if (existing) {
    if (hasAccessAt(existing, i.facilityId)) return { users, outcome: 'blocked', name: existing.name };
    return {
      users: users.map((u) => (u.id === existing.id ? { ...u, extraAccess: [...(u.extraAccess ?? []), { facilityId: i.facilityId, roleIds: [i.roleId] }] } : u)),
      outcome: 'reused', name: existing.name,
    };
  }
  const name = [i.firstName, i.middleName, i.lastName].map((p) => p.trim()).filter(Boolean).join(' ');
  const activation = activationResult(i.email);
  const user: UserAccount = {
    id: nextId('u'), name, email: i.email.trim(), recoveryEmail: null, roleIds: [i.roleId], facilityId: i.facilityId, group: facility.group,
    status: 'pending', activation, lastActive: new Date().toISOString(), designation: i.designation.trim(), employer: i.employer.trim(), phone: i.phone.trim(),
    suffix: i.suffix.trim(), preferredName: i.preferredName.trim(), employeeId: i.employeeId.trim(), employmentStatus: i.employmentStatus.trim(),
  };
  return { users: [...users, user], outcome: 'created', name, activation };
}

/** Facility fields an administrator may edit, with the name shown in the audit log. */
export const FACILITY_FIELDS: [keyof Facility, string][] = [
  ['name', 'name'], ['dohCode', 'DOH code'], ['philhealthAccreditation', 'PhilHealth accreditation'], ['street', 'street'], ['barangay', 'barangay'],
  ['region', 'region'], ['province', 'province'], ['city', 'municipality'], ['postalCode', 'postal code'], ['phone', 'phone'], ['email', 'email'],
  ['contactPerson', 'contact person'], ['documents', 'documents received'],
];

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'signIn':
      return { ...state, signedIn: true, me: action.me, scope: action.scope, users: action.users ?? state.users, sessions: action.sessions ?? state.sessions, audit: action.audit ?? state.audit, auditCursor: action.auditCursor ?? null, modules: action.modules ?? state.modules, facilityRev: state.facilityRev + 1, lastUpdated: new Date().toISOString() };
    case 'signInSample': {
      // Sample data: made-up people, requests, sessions and audit entries. Nothing is read from or sent to the server.
      // A Facility Admin sees their own facility only.
      const mine = action.me.roleIds.includes('supervisory') ? undefined : USERS.find((u) => u.email === action.me.email)?.facilityId;
      const name = mine ? facilityName(mine) : '';
      return {
        ...state, signedIn: true, me: action.me, scope: action.scope, sample: true,
        users: mine ? USERS.filter((u) => atFacility(u, mine)) : USERS, modules: MODULES,
        requests: mine ? REQUESTS.filter((r) => r.facility === name) : REQUESTS,
        sessions: mine ? SESSIONS.filter((x) => x.facility === name) : SESSIONS,
        audit: mine ? AUDIT.filter((a) => a.facility === name) : AUDIT,
        facilityRev: state.facilityRev + 1, lastUpdated: new Date().toISOString(),
      };
    }
    case 'loadActivity':
      return { ...state, modules: action.modules ?? state.modules, sessions: action.sessions ?? state.sessions, audit: action.audit ?? state.audit, auditCursor: action.audit ? action.auditCursor ?? null : state.auditCursor, lastUpdated: new Date().toISOString() };
    case 'appendAudit': {
      const seen = new Set(state.audit.map((a) => a.id));
      return { ...state, audit: [...state.audit, ...action.audit.filter((a) => !seen.has(a.id))], auditCursor: action.auditCursor };
    }
    case 'loadUsers':
      return { ...state, users: action.users, facilityRev: state.facilityRev + 1, lastUpdated: new Date().toISOString() };
    case 'signOut':
      return apiConfigured ? { ...initial, facilityRev: state.facilityRev + 1 } : { ...state, signedIn: false };
    case 'setScope':
      return { ...state, scope: action.scope };
    case 'refresh':
      return { ...state, lastUpdated: new Date().toISOString() };
    case 'decide': {
      // Approval is not execution (Team Decision 5): this only records the decision. "Apply change" is a separate step.
      const req = state.requests.find((r) => r.id === action.id);
      if (!req || req.status !== 'pending') return state;
      const reviewedAt = new Date().toISOString();
      const requests = state.requests.map((r) =>
        r.id === action.id ? { ...r, status: action.decision, reviewedAt, reviewedBy: state.me.name, reason: action.reason } : r,
      );
      const verb = action.decision === 'approved' ? 'Approved' : action.decision === 'modified' ? 'Approved with changes' : 'Rejected';
      const useCase = req.category === 'FACILITY_USER_ONBOARDING' ? 'UC-AGA-04' : req.category === 'FACILITY_USER_ACCESS_CHANGE' ? 'UC-AGA-06' : 'UC-FMG-05';
      return {
        ...state, requests,
        audit: logEvent(state, useCase, `${verb}: ${req.title}`, req.group, req.facility, `${req.subject}.${action.reason ? ` Reason: ${action.reason}.` : ''} Nothing has changed yet.`),
      };
    }
    case 'applyRequest': {
      const req = state.requests.find((r) => r.id === action.id);
      if (!req || req.applied || (req.status !== 'approved' && req.status !== 'modified')) return state;
      let { users, modules } = state;
      let useCase = 'UC-FMG-03';
      if (req.category === 'FACILITY_USER_ACCESS_CHANGE' && req.userId && req.newRoleId) {
        useCase = 'UC-AGA-02';
        users = users.map((u) => (u.id === req.userId ? { ...u, roleIds: [req.newRoleId as string] } : u));
      } else if (req.category === 'FACILITY_USER_ONBOARDING' && req.newUser) {
        useCase = 'UC-IAL-01';
        const draft = req.newUser;
        users = [...users, {
          id: nextId('u'), name: draft.name, email: draft.email, recoveryEmail: null, roleIds: [draft.roleId],
          facilityId: draft.facilityId, group: FACILITIES.find((f) => f.id === draft.facilityId)?.group ?? 'wah4c', status: 'active' as const, lastActive: new Date().toISOString(),
        }];
      } else if (req.category === 'FACILITY_MODULE_CHANGE' && req.moduleId) {
        modules = modules.map((m) => (m.id === req.moduleId ? { ...m, state: 'on' as const, facilities: m.facilities + 1 } : m));
      }
      const appliedAt = new Date().toISOString();
      return {
        ...state, users, modules,
        requests: state.requests.map((r) => (r.id === req.id ? { ...r, applied: true, appliedAt } : r)),
        audit: logEvent(state, useCase, `Applied: ${req.title}`, req.group, req.facility, `${req.subject}.`),
      };
    }
    case 'requestModule': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod) return state;
      const request: ChangeRequest = {
        id: nextId('r'), category: 'FACILITY_MODULE_CHANGE', title: 'Facility module change', subject: `${mod.name} for all facilities`,
        detail: `Reason given: ${action.reason}`, requestedBy: `${state.me.name} (on behalf of a facility)`, group: 'all', facility: 'All facilities',
        requestedAt: new Date().toISOString(), dueAt: ago(-3 * 86_400_000), status: 'pending', applied: false, moduleId: mod.id,
      };
      return {
        ...state,
        requests: [request, ...state.requests],
        audit: logEvent(state, 'UC-FMG-04', `Asked to turn on ${mod.name}`, 'all', 'All facilities', `Reason: ${action.reason}`),
      };
    }
    case 'cancelModuleRequest': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod) return state;
      return {
        ...state,
        requests: state.requests.filter((r) => !(r.category === 'FACILITY_MODULE_CHANGE' && r.moduleId === mod.id && r.status === 'pending')),
        audit: logEvent(state, 'UC-FMG-04', `Cancelled the request to turn on ${mod.name}`, 'all', 'All facilities'),
      };
    }
    case 'retryModuleSetup': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod) return state;
      return {
        ...state,
        modules: state.modules.map((m) => (m.id === mod.id ? { ...m, state: 'on' as const, facilities: Math.max(1, m.facilities) } : m)),
        audit: logEvent(state, 'UC-FMG-03', `Set up ${mod.name} again`, 'all', 'All facilities', 'The module is now on.'),
      };
    }
    case 'createFacility': {
      const f = action.facility;
      if (FACILITIES.some((x) => x.id === f.id)) return state; // already registered: running twice changes nothing
      upsertFacility(f);
      const gets = f.type === 'Client head office' ? [] : TYPE_MODULES[f.type];
      return {
        ...state, facilityRev: state.facilityRev + 1,
        modules: state.modules.map((m) => (gets.includes(m.id) ? { ...m, facilities: m.facilities + 1 } : m)),
        audit: logEvent(state, 'UC-FMG-01', `Onboarded the facility ${f.name}`, f.group, f.name,
          `${f.type} in ${f.city}, ${f.province}, ${f.region}. DOH code ${f.dohCode}. Initial modules: ${gets.length === 0 ? 'none' : gets.map((id) => state.modules.find((m) => m.id === id)?.name ?? id).join(', ')}.`),
      };
    }
    case 'updateFacility': {
      const f = action.facility;
      const before = FACILITIES.find((x) => x.id === f.id);
      if (!before) return state;
      const changed = FACILITY_FIELDS.filter(([k]) => JSON.stringify(before[k]) !== JSON.stringify(f[k])).map(([, label]) => label);
      if (changed.length === 0) return state;
      upsertFacility(f);
      return {
        ...state, facilityRev: state.facilityRev + 1,
        audit: logEvent(state, 'UC-FMG-02', `Updated the information of ${f.name}`, f.group, f.name, `Changed: ${changed.join(', ')}.`),
      };
    }
    case 'createUser': {
      const facility = FACILITIES.find((f) => f.id === action.input.facilityId);
      const r = onboardPerson(state.users, action.input);
      if (!facility || r.outcome === 'blocked') return state;
      const failed = r.activation === 'failed';
      return {
        ...state, users: r.users,
        audit: logEvent(state, 'UC-AGA-09', r.outcome === 'reused' ? `Added facility access for ${r.name} (existing account reused)` : `Onboarded ${r.name}`, facility.group, facility.name,
          r.outcome === 'reused'
            ? `${roleNames([action.input.roleId])} at ${facility.name}. The existing account was reused and no new activation link was sent.`
            : `${roleNames([action.input.roleId])}. Pending Activation. ${failed ? 'The activation link could not be delivered.' : 'Activation link sent to the personal email.'} Data Privacy Statement and Terms accepted.`,
          'success', 'User', state.me.name, failed ? 'medium' : 'info'),
      };
    }
    case 'batchOnboard': {
      const facility = FACILITIES.find((f) => f.id === action.facilityId);
      if (!facility) return state;
      // All or nothing (UC-AGA-08): if any row cannot be applied, nothing changes.
      let users = state.users; let created = 0; let reused = 0; let failedLinks = 0;
      for (const input of action.rows) {
        const r = onboardPerson(users, input);
        if (r.outcome === 'blocked') return state;
        users = r.users;
        if (r.outcome === 'reused') reused++; else { created++; if (r.activation === 'failed') failedLinks++; }
      }
      return {
        ...state, users,
        audit: logEvent(state, 'UC-AGA-08', `Onboarded ${action.rows.length} ${action.rows.length === 1 ? 'person' : 'people'} in a batch`, facility.group, facility.name,
          `${created} new ${created === 1 ? 'account' : 'accounts'} in Pending Activation, ${reused} existing ${reused === 1 ? 'account' : 'accounts'} reused. ${failedLinks > 0 ? `${failedLinks} activation ${failedLinks === 1 ? 'link' : 'links'} could not be delivered.` : 'All activation links were sent.'}`,
          'success', 'User', state.me.name, failedLinks > 0 ? 'medium' : 'info'),
      };
    }
    case 'resendActivation': {
      const user = state.users.find((u) => u.id === action.userId);
      if (!user || user.status !== 'pending') return state;
      const result = activationResult(user.email);
      return {
        ...state,
        users: state.users.map((u) => (u.id === user.id ? { ...u, activation: result } : u)),
        audit: logEvent(state, 'UC-IAL-01', `Resent the activation link to ${user.name}`, user.group, facilityName(user.facilityId),
          result === 'sent' ? 'Activation link sent to the personal email. The account stays Pending Activation.' : 'The activation link could not be delivered. The account stays Pending Activation.',
          'success', 'User', state.me.name, result === 'sent' ? 'info' : 'medium'),
      };
    }
    case 'updateUser': {
      const user = state.users.find((u) => u.id === action.userId);
      if (!user) return state;
      return {
        ...state,
        users: state.users.map((u) => (u.id === user.id ? { ...u, roleIds: action.roleIds, facilityId: action.facilityId } : u)),
        audit: logEvent(state, 'UC-AGA-02', `Changed access for ${user.name}`, user.group, facilityName(action.facilityId),
          `Roles: ${roleNames(action.roleIds)}. Reason: ${action.reason}`),
      };
    }
    case 'setUserStatus': {
      const user = state.users.find((u) => u.id === action.userId);
      if (!user) return state;
      const deactivating = action.status === 'deactivated';
      // Deactivated denies access and invalidates active sessions; Inactive alone does not.
      const sessions = deactivating
        ? state.sessions.map((s) => (s.person === user.name && s.status === 'active' ? { ...s, status: 'invalidated' as const } : s))
        : state.sessions;
      return {
        ...state, sessions,
        users: state.users.map((u) => (u.id === user.id ? { ...u, status: action.status, activation: undefined } : u)),
        audit: logEvent(state, 'UC-IAL-02', `${deactivating ? 'Deactivated' : 'Reactivated'} the account of ${user.name}`, user.group, facilityName(user.facilityId), `Reason: ${action.reason}`),
      };
    }
    case 'endSession': {
      // Client answer: only a Super Admin (WAH Management) can end a session; a Facility Admin cannot.
      if (!state.me.roleIds.includes('supervisory')) return state;
      const session = state.sessions.find((s) => s.id === action.id);
      if (!session) return state;
      return {
        ...state,
        sessions: state.sessions.map((s) => (s.id === session.id ? { ...s, status: 'terminated' as const } : s)),
        audit: logEvent(state, 'UC-ASS-04', `Ended a session for ${session.person}`, session.group, session.facility, session.device),
      };
    }
    case 'turnModuleOff': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod) return state;
      return {
        ...state,
        modules: state.modules.map((m) => (m.id === mod.id ? { ...m, state: 'not-on' as const } : m)),
        audit: logEvent(state, 'UC-FMG-03', `Turned off ${mod.name}`, 'all', 'All facilities', `Reason: ${action.reason}`, 'success', 'User', state.me.name, 'medium'),
      };
    }
    default:
      return state;
  }
}

interface Store extends State {
  dispatch: (action: Action) => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const value = useMemo<Store>(() => ({ ...state, dispatch }), [state]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

/** Records tagged 'all' (ecosystem-wide) show in every scope. */
export function inScope<T extends { group: EventGroup }>(items: T[], scope: Scope): T[] {
  return scope === 'all' ? items : items.filter((i) => i.group === scope || i.group === 'all');
}
