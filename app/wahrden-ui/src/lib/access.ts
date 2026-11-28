import { useStore } from './store';

/**
 * Who may open what in the WAHrden admin console. Enforced here and not by the layout, so every screen, tab and button asks the same
 * question. Display only in this prototype: the real rule must also be enforced on the server (WAH4H's access-control note).
 *
 * Super Admin (Supervisory in the client's questionnaire): everything.
 * Administrator (facility administrator): their own group's people, facilities, sessions and audit log. Not the global decisions.
 * Every other role signs in through WAHrden and goes on to their WAH app; they open no admin screens, only the personnel portal.
 * The Administrator limits are an assumption from the client's Section 6 (Tech Team decides access, Health Program Partner decides modules).
 */
const CENTRAL_ONLY = ['/approvals', '/modules', '/modules/assignment', '/access/roles', '/analytics', '/reports', '/settings'];

export const isCentral = (roleIds: string[]): boolean => roleIds.includes('supervisory');
export const isAdminRole = (roleIds: string[]): boolean => isCentral(roleIds) || roleIds.includes('administrator');

export function canOpen(path: string, roleIds: string[]): boolean {
  if (path === '/login' || path === '/signed-out') return true;
  if (isCentral(roleIds)) return true;
  if (roleIds.includes('administrator')) return !CENTRAL_ONLY.includes(path);
  return path === '/portal';
}

/** Whether this person may change people's access directly. Administrators ask the Tech Team instead. */
export const canChangeAccess = (roleIds: string[]): boolean => isCentral(roleIds);

export function useCan() {
  const { me } = useStore();
  return {
    open: (path: string) => canOpen(path, me.roleIds),
    link: (path: string): string | undefined => (canOpen(path, me.roleIds) ? path : undefined),
    changeAccess: canChangeAccess(me.roleIds),
    central: isCentral(me.roleIds),
    admin: isAdminRole(me.roleIds),
  };
}
