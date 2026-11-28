import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';
import { AUDIT, MODULES, REQUESTS, ROLE_PERMISSIONS, SESSIONS, USERS, ago, facilityName, roleName } from './data';
import type {
  AccessStatus, AuditEvent, ChangeRequest, GroupId, ModuleEntry, Scope, SessionEntry, UserAccount,
} from './types';

export const ACTOR = { name: 'Lara Mendoza', role: 'Super administrator' };

interface State {
  signedIn: boolean;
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
  | { type: 'signIn'; scope: Scope }
  | { type: 'signOut' }
  | { type: 'setScope'; scope: Scope }
  | { type: 'refresh' }
  | { type: 'decide'; id: string; decision: 'approved' | 'rejected'; reason: string }
  | { type: 'requestModule'; moduleId: string; reason: string }
  | { type: 'cancelModuleRequest'; moduleId: string }
  | { type: 'updateUser'; userId: string; roleId: string; facilityId: string; reason: string }
  | { type: 'setUserStatus'; userId: string; status: AccessStatus; reason: string }
  | { type: 'endSession'; id: string }
  | { type: 'savePermissions'; roleId: string; perms: string[]; reason: string };

const initial: State = {
  signedIn: false,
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

function logEvent(state: State, action: string, group: GroupId, facility: string, detail?: string): AuditEvent[] {
  const event: AuditEvent = {
    id: nextId('a'), action, person: ACTOR.name, facility, group, at: new Date().toISOString(), result: 'authorized', detail,
  };
  return [event, ...state.audit];
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'signIn':
      return { ...state, signedIn: true, scope: action.scope, lastUpdated: new Date().toISOString() };
    case 'signOut':
      return { ...state, signedIn: false };
    case 'setScope':
      return { ...state, scope: action.scope };
    case 'refresh':
      return { ...state, lastUpdated: new Date().toISOString() };
    case 'decide': {
      const req = state.requests.find((r) => r.id === action.id);
      if (!req) return state;
      const decidedAt = new Date().toISOString();
      const requests = state.requests.map((r) =>
        r.id === action.id ? { ...r, status: action.decision, decidedAt, decidedBy: ACTOR.name, reason: action.reason } : r,
      );
      let { users, modules } = state;
      if (action.decision === 'approved') {
        if (req.kind === 'role' && req.userId && req.newRoleId) {
          users = users.map((u) => (u.id === req.userId ? { ...u, roleId: req.newRoleId as string } : u));
        }
        if (req.kind === 'onboarding' && req.userId) {
          users = users.map((u) => (u.id === req.userId ? { ...u, status: 'active' as const } : u));
        }
        if (req.kind === 'module' && req.moduleId) {
          modules = modules.map((m) => (m.id === req.moduleId ? { ...m, state: 'on' as const, facilities: 1 } : m));
        }
      } else if (req.kind === 'module' && req.moduleId) {
        modules = modules.map((m) => (m.id === req.moduleId ? { ...m, state: 'not-on' as const } : m));
      }
      const verb = action.decision === 'approved' ? 'Approved' : 'Rejected';
      return {
        ...state, requests, users, modules,
        audit: logEvent(state, `${verb} a request: ${req.title}`, req.group, req.facility, `${req.subject}. Reason: ${action.reason || 'none given'}.`),
      };
    }
    case 'requestModule': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod) return state;
      const request: ChangeRequest = {
        id: nextId('r'), kind: 'module', title: 'Turn on a module', subject: `${mod.name} for ${mod.owner}`,
        detail: `Reason given: ${action.reason}`, group: mod.group, facility: mod.owner,
        requestedAt: new Date().toISOString(), dueAt: ago(-3 * 86_400_000), status: 'pending', moduleId: mod.id,
      };
      return {
        ...state,
        modules: state.modules.map((m) => (m.id === mod.id ? { ...m, state: 'requested' as const } : m)),
        requests: [request, ...state.requests],
        audit: logEvent(state, `Asked to turn on ${mod.name}`, mod.group, mod.owner, `Reason: ${action.reason}`),
      };
    }
    case 'cancelModuleRequest': {
      const mod = state.modules.find((m) => m.id === action.moduleId);
      if (!mod) return state;
      return {
        ...state,
        modules: state.modules.map((m) => (m.id === mod.id ? { ...m, state: 'not-on' as const } : m)),
        requests: state.requests.filter((r) => !(r.kind === 'module' && r.moduleId === mod.id && r.status === 'pending')),
        audit: logEvent(state, `Cancelled the request to turn on ${mod.name}`, mod.group, mod.owner),
      };
    }
    case 'updateUser': {
      const user = state.users.find((u) => u.id === action.userId);
      if (!user) return state;
      return {
        ...state,
        users: state.users.map((u) => (u.id === user.id ? { ...u, roleId: action.roleId, facilityId: action.facilityId } : u)),
        audit: logEvent(state, `Changed access for ${user.name}`, user.group, facilityName(action.facilityId),
          `Role: ${roleName(action.roleId)}. Reason: ${action.reason}`),
      };
    }
    case 'setUserStatus': {
      const user = state.users.find((u) => u.id === action.userId);
      if (!user) return state;
      const verb = action.status === 'suspended' ? 'Suspended' : 'Restored';
      return {
        ...state,
        users: state.users.map((u) => (u.id === user.id ? { ...u, status: action.status } : u)),
        audit: logEvent(state, `${verb} the account of ${user.name}`, user.group, facilityName(user.facilityId), `Reason: ${action.reason}`),
      };
    }
    case 'endSession': {
      const session = state.sessions.find((s) => s.id === action.id);
      if (!session) return state;
      return {
        ...state,
        sessions: state.sessions.map((s) => (s.id === session.id ? { ...s, status: 'ended' as const } : s)),
        audit: logEvent(state, `Ended a session for ${session.person}`, session.group, session.facility, session.device),
      };
    }
    case 'savePermissions': {
      return {
        ...state,
        permissions: { ...state.permissions, [action.roleId]: action.perms },
        audit: logEvent(state, `Changed permissions for ${roleName(action.roleId)}`, 'wah4c', 'All facilities', `Reason: ${action.reason}`),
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

export function inScope<T extends { group: GroupId }>(items: T[], scope: Scope): T[] {
  return scope === 'all' ? items : items.filter((i) => i.group === scope);
}
