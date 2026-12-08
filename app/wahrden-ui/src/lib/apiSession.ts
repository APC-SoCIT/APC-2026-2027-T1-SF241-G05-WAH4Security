import { apiEnabled, isSampleMode, listFacilities, listRoles, listUsers, setSampleMode, signOut as apiSignOut, type WhoAmI } from './api';
import { facilityFromApi, meFromApi, roleIdMap, userFromApi } from './apiMap';
import { replaceFacilities } from './data';
import type { Me } from './store';
import type { Scope, UserAccount } from './types';

export interface PortalSession { me: Me; scope: Scope; users: UserAccount[] }

/**
 * Everything the portal needs right after sign-in, read from the API: who the person is, and for administrators the facilities,
 * roles and people they may see. Personnel open only the personnel portal, so nothing else is read for them (the API would refuse it).
 * The facilities go into the shared facility list that the screens already read from.
 */
export async function loadPortal(who: WhoAmI): Promise<PortalSession> {
  const { me, scope } = meFromApi(who);
  if (who.role === 'Personnel') { replaceFacilities([]); return { me, scope, users: [] }; }
  const [facilities, roles, users] = await Promise.all([listFacilities(), listRoles(), listUsers()]);
  const mapped = facilities.map(facilityFromApi);
  replaceFacilities(mapped);
  const byId = new Map(mapped.map((f) => [f.id, f]));
  const roleIds = roleIdMap(roles);
  return { me, scope, users: users.map((u) => userFromApi(u, byId, roleIds)) };
}

/** Ends the session on the server and clears the facility list. */
export async function endPortalSession(): Promise<void> {
  // Sample data mode never signed in to the server, so leaving it only switches the portal back to the real sign-in.
  if (isSampleMode()) { setSampleMode(false); replaceFacilities([]); return; }
  if (!apiEnabled) return;
  await apiSignOut();
  replaceFacilities([]);
}
