import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';
import { AUDIT, FACILITIES, MODULES, REQUESTS, ROLE_PERMISSIONS, SESSIONS, USERS, ago, facilityName, roleName } from './data';
import type {
  AuditActorType, AuditEvent, AuditSeverity, ChangeRequest, EventGroup, ModuleEntry, Scope, SessionEntry, UserAccount,
} from './types';

/** The signed-in person. Scope follows the account: Super Admins and Auditors see every WAH group, group and facility admins see their own. */
export interface Me { name: string; role: string; roleId: string; email: string; canSwitchScope: boolean }
export const DEFAULT_ME: Me = { name: 'Super Administrator', role: 'WAH Super Admin', roleId: 'super-admin', email: 'admin@wah.gov.ph', canSwitchScope: true };

interface State {
  signedIn: boolean;
  me: Me;
  scope: Scope;
  users: UserAccount[];
  modules: ModuleEntry[];
  requests: ChangeRequest[];
  sessions: SessionEntry[];
  audit: AuditEvent[];
  permissions: Record<string, string[]>;
  lastUpdated: string;
}

type Action =
  | { type: 'signIn'; scope: Scope; me: Me }
  | { type: 'signOut' }
  | { type: 'setScope'; scope: Scope }
  | { type: 'refresh' }
  | { type: 'decide'; id: string; decision: 'approved' | 'modified' | 'rejected'; reason: string }
  | { type: 'applyRequest'; id: string }
  | { type: 'requestModule'; moduleId: string; reason: string }
  | { type: 'cancelModuleRequest'; moduleId: string }
  | { type: 'retryModuleSetup'; moduleId: string }
  | { type: 'updateUser'; userId: string; roleId: string; facilityId: string; reason: string }
  | { type: 'setUserStatus'; userId: string; status: 'active' | 'deactivated'; reason: string }
  | { type: 'endSession'; id: string }
  | { type: 'endSessions'; ids: string[] }
  | { type: 'turnModuleOff'; moduleId: string; reason: string }
  | { type: 'savePermissions'; roleId: string; perms: string[]; reason: string };

const initial: State = {
  signedIn: false,
  me: DEFAULT_ME,
  scope: 'all',
  users: USERS,
  modules: MODULES,
  requests: REQUESTS,
  sessions: SESSIONS,
  audit: AUDIT,
  permissions: ROLE_PERMISSIONS,
  lastUpdated: ago(0),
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

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'signIn':
      return { ...state, signedIn: true, me: action.me, scope: action.scope, lastUpdated: new Date().toISOString() };
    case 'signOut':
      return { ...state, signedIn: false };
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
        users = users.map((u) => (u.id === req.userId ? { ...u, roleId: req.newRoleId as string } : u));
      } else if (req.category === 'FACILITY_USER_ONBOARDING' && req.newUser) {
        useCase = 'UC-IAL-01';
        const draft = req.newUser;
        users = [...users, {
          id: nextId('u'), name: draft.name, email: draft.email, recoveryEmail: null, roleId: draft.roleId,
          facilityId: draft.facilityId, group: FACILITIES.find((f) => f.id === draft.facilityId)?.group ?? 'wah4c', status: 'active' as const, lastActive: new Date().toISOString(), mfa: false, modules: [],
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
    case 'updateUser': {
      const user = state.users.find((u) => u.id === action.userId);
      if (!user) return state;
      return {
        ...state,
        users: state.users.map((u) => (u.id === user.id ? { ...u, roleId: action.roleId, facilityId: action.facilityId } : u)),
        audit: logEvent(state, 'UC-AGA-02', `Changed access for ${user.name}`, user.group, facilityName(action.facilityId),
          `Role: ${roleName(action.roleId)}. Reason: ${action.reason}`),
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
        users: state.users.map((u) => (u.id === user.id ? { ...u, status: action.status } : u)),
        audit: logEvent(state, 'UC-IAL-02', `${deactivating ? 'Deactivated' : 'Reactivated'} the account of ${user.name}`, user.group, facilityName(user.facilityId), `Reason: ${action.reason}`),
      };
    }
    case 'endSession': {
      const session = state.sessions.find((s) => s.id === action.id);
      if (!session) return state;
      return {
        ...state,
        sessions: state.sessions.map((s) => (s.id === session.id ? { ...s, status: 'terminated' as const } : s)),
        audit: logEvent(state, 'UC-ASS-04', `Ended a session for ${session.person}`, session.group, session.facility, session.device),
      };
    }
    case 'savePermissions': {
      return {
        ...state,
        permissions: { ...state.permissions, [action.roleId]: action.perms },
        audit: logEvent(state, 'UC-AGA-01', `Changed permissions for ${roleName(action.roleId)}`, 'all', 'WAHrden System', `Reason: ${action.reason}`, 'success', 'User', state.me.name, 'high'),
      };
    }
    case 'endSessions': {
      const ending = state.sessions.filter((s) => action.ids.includes(s.id) && s.status === 'active');
      if (ending.length === 0) return state;
      return {
        ...state,
        sessions: state.sessions.map((s) => (ending.some((e) => e.id === s.id) ? { ...s, status: 'terminated' as const } : s)),
        audit: logEvent(state, 'UC-ASS-04', `Ended ${ending.length} high-risk ${ending.length === 1 ? 'session' : 'sessions'}`, 'all', 'WAHrden System', ending.map((e) => e.person).join(', '), 'success', 'User', state.me.name, 'high'),
      };
    }
    case 'turnModuleOff': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod || mod.critical) return state;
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
