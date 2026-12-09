import { inferProvince } from './places';
import { FACILITIES, ROLES } from './data';
import type { ApiAuditRecord, ApiFacility, ApiModule, ApiRole, ApiSession, ApiUser, WhoAmI } from './api';
import type { Me } from './store';
import type { AccountStatus, AuditEvent, CreateUserInput, EventGroup, Facility, FacilityType, GroupId, ModuleEntry, Scope, ServiceApp, SessionEntry, UserAccount } from './types';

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
    province: f.address.province ?? inferProvince(f.address.region ?? '', f.address.cityMunicipality ?? ''),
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

// ---- Sessions and the audit log ----

/** "TerminateActiveSession" becomes "Terminate active session". */
const words = (code: string): string => {
  const t = code.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** A plain device name from a User-Agent string. */
function deviceOf(ua: string | null | undefined): string {
  if (!ua) return 'Unknown device';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone or iPad';
  if (/Android/i.test(ua)) return 'Android phone or tablet';
  if (/Windows/i.test(ua)) return 'Windows computer';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux computer';
  return 'Unknown device';
}

function browserOf(ua: string | null | undefined): string {
  if (!ua) return 'Unknown browser';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\/|Opera/.test(ua)) return 'Opera';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Unknown browser';
}

const facilityLabel = (id: string | null): string => (id ? FACILITIES.find((f) => f.id === id)?.name ?? 'Another facility' : 'No facility');

const SERVICE_APPS: ServiceApp[] = ['WAH4C', 'WAH4H', 'WAH4PCE'];

/**
 * A module from GET /modules. A Super Admin gets counts per state: it is on when any facility has it Enabled, "setup failed" when none does but some
 * facility's setup failed, and off otherwise. A Facility Admin gets the state at their own facility instead (counts are not given to them).
 */
export function moduleFromApi(m: ApiModule): ModuleEntry {
  const c = m.facilityCounts;
  const state: ModuleEntry['state'] = !m.active ? 'not-on'
    : c ? (c.Enabled > 0 ? 'on' : c.ConfigFailed > 0 ? 'config-failed' : 'not-on')
    : m.statusAtFacility === 'Enabled' ? 'on' : m.statusAtFacility === 'ConfigFailed' ? 'config-failed' : 'not-on';
  return { id: m.id, name: m.name, summary: `${m.serviceCode === 'WAH4C' ? 'WAH4Clinic' : m.serviceCode === 'WAH4H' ? 'WAH4Hospital' : m.serviceCode} module.`, state, facilities: c?.Enabled ?? (state === 'on' ? 1 : 0) };
}

/** A live session from GET /sessions. The person's name, facility and group come from the Users list already loaded. */
export function sessionFromApi(s: ApiSession, users: Map<string, UserAccount>, now = Date.now()): SessionEntry {
  const user = users.get(s.userId);
  const expired = Date.parse(s.idleExpiresAt) <= now || Date.parse(s.absoluteExpiresAt) <= now;
  return {
    id: s.id,
    person: user?.name ?? s.email,
    facility: user ? facilityLabel(user.facilityId || null) : 'Unknown facility',
    group: user?.group ?? 'all',
    app: SERVICE_APPS.find((a) => a === s.serviceCode) ?? 'WAHrden_Portal',
    signedInAt: s.createdAt,
    lastActiveAt: s.lastSeenAt,
    status: expired ? 'expired' : 'active',
    device: deviceOf(s.userAgent),
    browser: browserOf(s.userAgent),
    ip: s.clientIp ?? 'Not recorded',
  };
}

/** One audit record from GET /audit, in the shape the audit log screen already shows. */
export function auditFromApi(r: ApiAuditRecord, users: Map<string, UserAccount>): AuditEvent {
  const actorType = r.actor.type === 'Service' ? 'External_Service' : r.actor.type;
  const actor =
    r.actor.type === 'User' ? (r.actor.id ? users.get(r.actor.id)?.name ?? 'Another account' : 'Unidentified person')
    : r.actor.type === 'Service' ? r.actor.code ?? 'WAH service'
    : 'WAHrden';
  const group: EventGroup = r.wah_group === 'WAH4C' ? 'wah4c' : r.wah_group === 'WAH4H' ? 'wah4h' : 'all';
  return {
    id: r.record_id,
    severity: r.severity ?? 'info',
    ip: r.client?.ip ?? 'Not recorded',
    device: `${deviceOf(r.client?.user_agent)} · ${browserOf(r.client?.user_agent)}`,
    useCase: r.use_case_code ?? 'System task',
    action: words(r.action),
    actorType,
    actor,
    facility: facilityLabel(r.facility_id),
    group,
    at: r.occurred_at,
    outcome: r.outcome === 'Success' ? 'success' : r.outcome === 'Denied' ? 'denied' : 'failure',
    detail: r.reason ? `Reason: ${words(r.reason)}` : undefined,
  };
}

/** The server's id for a portal role (matched by name, as when reading), or null when the server has no role of that name. */
export function backendRoleId(portalId: string, roles: ApiRole[]): string | null {
  return roles.find((r) => portalRoleId(r.name) === portalId)?.id ?? null;
}

const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());

/** A facility as the server wants it for onboarding (with `code`) or an update (without `code` and the fixed type and system). */
export function facilityBody(f: Facility, mode: 'create' | 'update'): Record<string, unknown> {
  const code = f.dohCode.trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return {
    ...(mode === 'create' ? { code, wahGroup: f.group === 'wah4c' ? 'WAH4C' : 'WAH4H', facilityType: f.type } : {}),
    name: f.name.trim(),
    dohCode: f.dohCode.trim(),
    philhealthAccreditation: blank(f.philhealthAccreditation),
    address: { addressLine: blank(f.street), barangay: blank(f.barangay), cityMunicipality: blank(f.city), province: blank(f.province), region: blank(f.region), postalCode: blank(f.postalCode) },
    contactEmail: blank(f.email), contactPhone: blank(f.phone), contactPerson: blank(f.contactPerson),
    documents: { cipherkey: f.documents.cipherkey, moa: f.documents.moa, moaAnnexes: f.documents.moaAnnexes, nda: f.documents.nda },
  };
}

/** The user creation form as the server wants it. */
export function userBody(i: CreateUserInput, roleId: string): Record<string, unknown> {
  return {
    lastName: i.lastName.trim(), firstName: i.firstName.trim(), ...(i.middleName.trim() !== '' ? { middleName: i.middleName.trim() } : {}), sex: i.sex, birthday: i.birthday,
    email: i.email.trim(), phone: i.phone.trim(), designation: i.designation.trim(), employer: i.employer.trim(),
    facilityId: i.facilityId, roleId, dps: true, tac: true,
  };
}
