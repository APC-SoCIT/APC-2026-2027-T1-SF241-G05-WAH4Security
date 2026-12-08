import { ROLES } from './data';
import type { ApiFacility, ApiRole, ApiUser, WhoAmI } from './api';
import type { Me } from './store';
import type { AccountStatus, Facility, FacilityType, GroupId, Scope, UserAccount } from './types';

/** The API names groups WAH4C and WAH4H; the portal uses lower-case ids. */
export const groupOf = (g: string | null | undefined): GroupId => (g === 'WAH4C' ? 'wah4c' : 'wah4h');

const STATUS: Record<string, AccountStatus> = { PendingActivation: 'pending', Active: 'active', Inactive: 'inactive', Deactivated: 'deactivated' };

/** The portal role ids that drive which screens a person may open (lib/access.ts). */
export function meFromApi(w: WhoAmI): { me: Me; scope: Scope } {
  const roleNames = [...new Set(w.facilities.flatMap((f) => f.roles.map((r) => r.name)))];
  const roleIds = w.role === 'Super Admin' ? ['supervisory'] : w.role === 'Facility Admin' ? ['administrator'] : roleNames.map(portalRoleId).filter((id): id is string => id !== null);
  const me: Me = {
    name: w.displayName,
    role: w.role === 'Personnel' ? roleNames[0] ?? 'Personnel' : w.role,
    roleIds,
    email: w.email,
    canSwitchScope: w.role === 'Super Admin',
  };
  const scope: Scope = w.role === 'Super Admin' ? 'all' : groupOf(w.facilities[0]?.wahGroup);
  return { me, scope };
}

/** A backend role name matched to the portal role of the same name, when there is one. */
function portalRoleId(name: string): string | null {
  const n = name.trim().toLowerCase();
  return ROLES.find((r) => r.name.toLowerCase() === n)?.id ?? null;
}

export function facilityFromApi(f: ApiFacility): Facility {
  return {
    id: f.id,
    name: f.name,
    group: groupOf(f.wahGroup),
    type: (f.facilityType ?? 'Rural Health Unit') as FacilityType,
    street: f.address.addressLine ?? '',
    region: f.address.region ?? '',
    province: f.address.province ?? '',
    city: f.address.cityMunicipality ?? '',
    barangay: f.address.barangay ?? '',
    postalCode: f.address.postalCode ?? '',
    phone: f.contact.phone ?? '',
    email: f.contact.email ?? '',
    contactPerson: f.contact.person ?? '',
    // The API gives a count of administrators here, not their names; the names come from the Users list.
    admins: [],
    dohCode: f.dohCode ?? '',
    philhealthAccreditation: f.philhealthAccreditation ?? '',
    documents: f.documents,
    active: f.status === 'Active',
  };
}

/** Backend role ids are UUIDs. Where a role has the same name as a portal role it takes the portal id, so screens and gating recognise it. */
export function roleIdMap(roles: ApiRole[]): Map<string, string> {
  return new Map(roles.map((r) => [r.id, portalRoleId(r.name) ?? r.id]));
}

export function userFromApi(u: ApiUser, facilities: Map<string, Facility>, roles: Map<string, string>): UserAccount {
  const access = u.facilities.map((f) => ({ facilityId: f.facilityId, roleIds: [...new Set(f.roleIds.map((r) => roles.get(r) ?? r))] }));
  const first = access[0];
  const facility = first ? facilities.get(first.facilityId) : undefined;
  return {
    id: u.id,
    name: u.displayName,
    email: u.email,
    recoveryEmail: null,
    roleIds: first?.roleIds ?? [],
    facilityId: first?.facilityId ?? '',
    group: facility?.group ?? 'wah4h',
    status: STATUS[u.status] ?? 'active',
    lastActive: u.lastLoginAt ?? u.createdAt,
    activation: u.activationEmail === 'Failed' ? 'failed' : u.activationEmail === 'Sent' ? 'sent' : undefined,
    extraAccess: access.slice(1),
  };
}
