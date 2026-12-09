import type { UserAccount } from './types';

/**
 * A Facility Admin sees their own facility only, not every facility of their WAH system (client rule: facilities are separate from each other).
 * This only decides what the screens show. The server must refuse the rest too, because anyone with a token could still ask it.
 */
export const atFacility = (u: UserAccount, facilityId: string): boolean => u.facilityId === facilityId || (u.extraAccess ?? []).some((a) => a.facilityId === facilityId);

/** The facility a signed-in Facility Admin is limited to, or null for a Super Admin (and when signed out). Set at sign-in. */
let own: string | null = null;
export const setOwnFacility = (id: string | null): void => { own = id; };
export const ownFacility = (): string | null => own;
