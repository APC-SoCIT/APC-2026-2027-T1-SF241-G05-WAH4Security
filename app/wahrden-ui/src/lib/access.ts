import { useStore } from './store';

/**
 * Who may open what in the WAHrden admin console. Enforced here and not by the layout, so every screen, tab and button asks the same
 * question. Display only in this prototype: the real rule must also be enforced on the server (WAH4H's access-control note).
 *
 * Super Admin (Supervisory in the client's questionnaire): everything.
 * Facility Admin (Administrator in the questionnaire): their own group's people, facilities, sessions and audit log, and the roles, access and
 * people of their own facility (the client says they are responsible for that facility's RBAC). Not the global decisions, and they cannot
 * move people to another facility or create facilities: only a Super Admin does those.
 * Every other role (healthcare personnel) cannot use WAHrden at all: they sign in through their WAH app, and the sign-in page refuses them here.
 * Which screens a Facility Admin may open is still an assumption; the client has not given the final permission matrix.
 */
const CENTRAL_ONLY = ['/approvals', '/modules', '/modules/assignment', '/access/roles', '/analytics', '/reports', '/settings'];

export const isCentral = (roleIds: string[]): boolean => roleIds.includes('supervisory');
export const isAdminRole = (roleIds: string[]): boolean => isCentral(roleIds) || roleIds.includes('administrator');

export function canOpen(path: string, roleIds: string[]): boolean {
  if (path === '/login' || path === '/signed-out') return true;
  if (isCentral(roleIds)) return true;
  if (roleIds.includes('administrator')) return !CENTRAL_ONLY.includes(path);
  return false;
}

/** Whether this person may change people's access directly. A Facility Admin may, but only inside their own facility (see useCan). */
export const canChangeAccess = (roleIds: string[]): boolean => isAdminRole(roleIds);

export function useCan() {
  const { me, users } = useStore();
  const myFacilityId = users.find((u) => u.email.toLowerCase() === me.email.toLowerCase())?.facilityId;
  return {
    /** A Super Admin edits anyone; a Facility Admin edits people at their own facility only. */
    editUser: (user: { facilityId: string }): boolean => isCentral(me.roleIds) || (me.roleIds.includes('administrator') && user.facilityId === myFacilityId),
    myFacilityId,
    open: (path: string) => canOpen(path, me.roleIds),
    link: (path: string): string | undefined => (canOpen(path, me.roleIds) ? path : undefined),
    changeAccess: canChangeAccess(me.roleIds),
    central: isCentral(me.roleIds),
    admin: isAdminRole(me.roleIds),
  };
}
