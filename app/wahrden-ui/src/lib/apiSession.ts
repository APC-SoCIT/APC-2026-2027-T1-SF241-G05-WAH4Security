import { apiEnabled, isSampleMode, listAudit, listFacilities, listModules, listRoles, listSessions, listUsers, setSampleMode, signOut as apiSignOut, type WhoAmI } from './api';
import { auditFromApi, backendRoleId, facilityFromApi, meFromApi, moduleFromApi, roleIdMap, sessionFromApi, userFromApi } from './apiMap';
import { replaceFacilities } from './data';
import { atFacility, ownFacility, setOwnFacility } from './ownFacility';
import type { Me } from './store';
import type { AuditEvent, ModuleEntry, Scope, SessionEntry, UserAccount } from './types';

export interface PortalSession { me: Me; scope: Scope; users: UserAccount[]; sessions?: SessionEntry[]; audit?: AuditEvent[]; auditCursor?: string | null; modules?: ModuleEntry[] }

/** What a read of the sessions and the audit log brought back. A part left out was not asked for; `failed` means a part that was asked for could not be read. */
export interface Activity { sessions?: SessionEntry[]; audit?: AuditEvent[]; auditCursor?: string | null; modules?: ModuleEntry[]; failed: boolean }

/**
 * Live sessions and/or the newest audit records. The audit read is itself written to the audit log, so it is one page (200 records)
 * and only when asked for; older records come through loadOlderAudit.
 */
export async function loadActivity(users: UserAccount[], want: { sessions?: boolean; audit?: boolean; modules?: boolean } = { sessions: true, audit: true, modules: true }): Promise<Activity> {
  const byId = new Map(users.map((u) => [u.id, u]));
  const [s, a, m] = await Promise.allSettled([want.sessions ? listSessions() : Promise.resolve(null), want.audit ? listAudit() : Promise.resolve(null), want.modules ? listModules() : Promise.resolve(null)]);
  const out: Activity = { failed: s.status === 'rejected' || a.status === 'rejected' || m.status === 'rejected' };
  if (m.status === 'fulfilled' && m.value) out.modules = m.value.map(moduleFromApi);
  // For a Facility Admin only the sessions of people at their own facility (the users list is already limited to them).
  if (s.status === 'fulfilled' && s.value) out.sessions = s.value.filter((x) => ownFacility() === null || byId.has(x.userId)).map((x) => sessionFromApi(x, byId));
  if (a.status === 'fulfilled' && a.value) { out.audit = a.value.records.map((x) => auditFromApi(x, byId)); out.auditCursor = a.value.nextCursor; }
  return out;
}

/** The next older page of audit records, from the cursor the last read gave. */
export async function loadOlderAudit(users: UserAccount[], cursor: string): Promise<{ audit: AuditEvent[]; auditCursor: string | null }> {
  const byId = new Map(users.map((u) => [u.id, u]));
  const page = await listAudit(cursor);
  return { audit: page.records.map((x) => auditFromApi(x, byId)), auditCursor: page.nextCursor };
}

/**
 * Everything the portal needs right after sign-in, read from the API: who the person is, and for administrators the facilities,
 * roles and people they may see. Personnel do not use WAHrden (the sign-in page ends their session), so nothing is read for them.
 * The facilities go into the shared facility list that the screens already read from.
 */
export async function loadPortal(who: WhoAmI): Promise<PortalSession> {
  const { me, scope } = meFromApi(who);
  setOwnFacility(who.role === 'Facility Admin' ? who.adminFacilityId : null);
  if (who.role === 'Personnel') { replaceFacilities([]); return { me, scope, users: [], sessions: [], audit: [], auditCursor: null }; }
  const [facilities, roles, users] = await Promise.all([listFacilities(), listRoles(), listUsers()]);
  const mine = ownFacility();
  // A Facility Admin sees their own facility and its people only, even if the server sends more.
  const mapped = facilities.map(facilityFromApi).filter((f) => mine === null || f.id === mine);
  replaceFacilities(mapped);
  const byId = new Map(mapped.map((f) => [f.id, f]));
  const roleIds = roleIdMap(roles);
  const mappedUsers = users.map((u) => userFromApi(u, byId, roleIds)).filter((u) => mine === null || atFacility(u, mine));
  const activity = await loadActivity(mappedUsers);
  const { failed: _failed, ...rest } = activity;
  return { me, scope, users: mappedUsers, ...rest };
}

/** Ends the session on the server and clears the facility list. */
export async function endPortalSession(): Promise<void> {
  // Sample data mode never signed in to the server, so leaving it only switches the portal back to the real sign-in.
  setOwnFacility(null);
  if (isSampleMode()) { setSampleMode(false); replaceFacilities([]); return; }
  if (!apiEnabled) return;
  await apiSignOut();
  replaceFacilities([]);
}

/** Reads the facilities and people again after a change (the server is the source of truth), and returns the people for the store. */
export async function reloadDirectory(): Promise<UserAccount[]> {
  const mine = ownFacility();
  const [facilities, roles, users] = await Promise.all([listFacilities(), listRoles(), listUsers()]);
  const mapped = facilities.map(facilityFromApi).filter((f) => mine === null || f.id === mine);
  replaceFacilities(mapped);
  const byId = new Map(mapped.map((f) => [f.id, f]));
  const roleIds = roleIdMap(roles);
  return users.map((u) => userFromApi(u, byId, roleIds)).filter((u) => mine === null || atFacility(u, mine));
}

/** The server's id for a portal role, or null when the server has no role by that name. */
export async function serverRoleId(portalId: string): Promise<string | null> {
  return backendRoleId(portalId, await listRoles());
}
