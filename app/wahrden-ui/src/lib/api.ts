/**
 * Client for the WAHrden API (backend branch feat/api-v1, docs/api/openapi.json).
 *
 * The base URL is set when the site is built (WAHRDEN_API_URL, for example https://wahrden-api.onrender.com/api/v1).
 * When it is not set the portal runs on its built-in prototype data, so the site keeps working before the API is deployed.
 *
 * Sign-in returns a token that is sent on every later call as `Authorization: Bearer <token>`. There are no cookies.
 * The token lives in sessionStorage (it goes when the tab closes) and in memory as a fallback when storage is blocked.
 * Errors from the API always look like { error: "<Code>" } with optional reason, fields and retryAfterSeconds.
 */
export const API_URL: string = (process.env.NEXT_PUBLIC_WAHRDEN_API_URL ?? '').trim().replace(/\/+$/, '');
/** True when the site was built with an API address. */
export const apiConfigured: boolean = API_URL !== '';
/**
 * True while the portal should talk to the server. It is the same as apiConfigured, except during "sample data" mode: a visitor who picks a
 * sample account on the sign-in page browses made-up people with no server calls at all. Leaving sample mode (sign out) turns it back on.
 * It is a live binding, so every screen that reads it sees the change.
 */
export let apiEnabled: boolean = apiConfigured;
let sampleMode = false;
export function setSampleMode(on: boolean): void { sampleMode = on && apiConfigured; apiEnabled = apiConfigured && !sampleMode; }
export function isSampleMode(): boolean { return sampleMode; }

const TOKEN_KEY = 'wahrden.session';
let memoryToken: string | null = null;

export function getToken(): string | null {
  if (memoryToken) return memoryToken;
  try { return window.sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setToken(token: string | null): void {
  memoryToken = token;
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token); else window.sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* storage blocked: the in-memory copy still works for this tab */ }
}

/** An error answer from the API, or 0 when the API could not be reached at all. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly reason?: string;
  readonly fields?: string[];
  /** For a wrong one-time code: how many tries are left before the sign-in is cancelled. */
  readonly attemptsLeft?: number;
  /** The server's own words for what it refused, when it gives any. */
  readonly detail?: string;
  readonly retryAfterSeconds?: number;
  constructor(status: number, code: string, extra: { reason?: string; fields?: string[]; retryAfterSeconds?: number; detail?: string; attemptsLeft?: number } = {}) {
    super(code);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.reason = extra.reason;
    this.fields = extra.fields;
    this.detail = extra.detail;
    this.attemptsLeft = extra.attemptsLeft;
    this.retryAfterSeconds = extra.retryAfterSeconds;
  }
}

let onSessionLost: (() => void) | null = null;
/** Called when the API says the session expired or was ended, so the app can send the person back to sign-in. */
export function setSessionLostHandler(fn: (() => void) | null): void { onSessionLost = fn; }

type Query = Record<string, string | number | boolean | undefined | null>;

function url(path: string, query?: Query): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') q.set(k, String(v));
  const s = q.toString();
  return `${API_URL}${path}${s ? `?${s}` : ''}`;
}

export async function request<T>(method: string, path: string, opts: { body?: unknown; query?: Query; auth?: boolean } = {}): Promise<T> {
  if (!apiEnabled) throw new ApiError(0, 'ApiNotConfigured');
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = getToken();
  if (opts.auth !== false && token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(url(path, opts.query), { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch {
    throw new ApiError(0, 'NetworkError');
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (!res.ok) {
    const d = (data ?? {}) as { error?: string; message?: string | string[]; reason?: string; fields?: string[]; retryAfterSeconds?: number; attemptsLeft?: number };
    const retry = d.retryAfterSeconds ?? (Number(res.headers.get('Retry-After')) || undefined);
    const err = new ApiError(res.status, typeof d.error === 'string' ? d.error : res.status === 429 ? 'RateLimited' : 'RequestFailed', { reason: d.reason, fields: d.fields, retryAfterSeconds: retry, attemptsLeft: typeof d.attemptsLeft === 'number' ? d.attemptsLeft : undefined, detail: ((Array.isArray(d.message) ? d.message.join('; ') : d.message) ?? (data ? JSON.stringify(data) : ''))?.toString().slice(0, 400) });
    // A 401 on a signed-in call means the session ran out: forget it and let the app go back to sign-in.
    if (res.status === 401 && opts.auth !== false && token) { setToken(null); onSessionLost?.(); }
    throw err;
  }
  return data as T;
}

// ---- Sign-in and sessions (UC-ASS-01, UC-ASS-03) ----

export interface SignInResult { token: string; sessionId: string; idleExpiresAt: string; absoluteExpiresAt: string }

export interface WhoAmI {
  userId: string;
  email: string;
  displayName: string;
  lastName: string | null;
  firstName: string | null;
  middleName: string | null;
  status: string;
  /** The portal's name for the caller's administrative role. */
  role: 'Super Admin' | 'Facility Admin' | 'Personnel';
  /** A Facility Admin's facility; null otherwise. */
  adminFacilityId: string | null;
  session: { id: string; serviceCode: string | null; idleExpiresAt: string; absoluteExpiresAt: string };
  facilities: { facilityId: string; facilityName: string; wahGroup: string | null; roles: { id: string; code: string; name: string }[]; permissions: string[] }[];
}

/** Sent instead of a session when the server wants a one-time code by email first (see docs/SIGNIN-OTP-API.md). */
export interface SignInChallenge { challengeRequired: true; challengeId: string; maskedEmail: string; expiresAt: string; resendAvailableAt?: string }
export type SignInOutcome = SignInResult | SignInChallenge;
export const isChallenge = (r: SignInOutcome): r is SignInChallenge => 'challengeRequired' in r && r.challengeRequired === true;

// A device the person chose to trust gets a token from the server, so the code is not asked for again on it. Kept per email in localStorage.
const DEVICE_KEY = 'wahrden.trusted-device.v1';
function readDevices(): Record<string, string> {
  try { return JSON.parse(window.localStorage.getItem(DEVICE_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}
export const getDeviceToken = (email: string): string | null => readDevices()[email.trim().toLowerCase()] ?? null;
export function setDeviceToken(email: string, token: string | null): void {
  try {
    const all = readDevices();
    if (token) all[email.trim().toLowerCase()] = token; else delete all[email.trim().toLowerCase()];
    window.localStorage.setItem(DEVICE_KEY, JSON.stringify(all));
  } catch { /* storage blocked: the code is simply asked again next time */ }
}

export async function signIn(email: string, password: string): Promise<SignInOutcome> {
  const deviceToken = getDeviceToken(email);
  const r = await request<SignInOutcome>('POST', '/auth/sessions', { body: { email: email.trim(), password, ...(deviceToken ? { deviceToken } : {}) }, auth: false });
  if (!isChallenge(r)) setToken(r.token);
  return r;
}

/** Second step: the one-time code from the email. On success this is the session, like a normal sign-in. */
export async function verifySignInCode(challengeId: string, code: string, trustDevice: boolean, email: string): Promise<SignInResult> {
  const r = await request<SignInResult & { deviceToken?: string }>('POST', '/auth/sessions/verify', { body: { challengeId, code, trustDevice }, auth: false });
  setToken(r.token);
  if (trustDevice && r.deviceToken) setDeviceToken(email, r.deviceToken);
  return r;
}

/** Sends a new code for the same sign-in. The old code stops working. */
export const resendSignInCode = (challengeId: string) =>
  request<{ expiresAt: string; resendAvailableAt?: string }>('POST', `/auth/sessions/challenges/${encodeURIComponent(challengeId)}/resend`, { body: {}, auth: false });

export const whoAmI = () => request<WhoAmI>('GET', '/auth/me');

export async function signOut(): Promise<void> {
  try { await request<unknown>('DELETE', '/auth/sessions/current'); } catch { /* the session is dropped here either way */ }
  setToken(null);
}

export const changePassword = (currentPassword: string, newPassword: string) =>
  request<{ passwordChangedAt: string }>('PUT', '/auth/password', { body: { currentPassword, newPassword } });

// ---- Reads behind the Users and Facilities screens ----

export interface ApiFacility {
  id: string;
  code: string;
  name: string;
  facilityType: string | null;
  wahGroup: string | null;
  status: string;
  dohCode: string | null;
  philhealthAccreditation: string | null;
  address: { addressLine: string | null; barangay: string | null; cityMunicipality: string | null; province: string | null; region: string | null; postalCode: string | null };
  contact: { email: string | null; phone: string | null; person: string | null };
  documents: { cipherkey: boolean; moa: boolean; moaAnnexes: boolean; nda: boolean };
  peopleCount: number;
  administratorCount: number;
}

export interface ApiUser {
  id: string;
  email: string;
  displayName: string;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  activationEmail: 'Sent' | 'Failed' | null;
  facilities: { facilityId: string; facilityName: string; roleIds: string[] }[];
}

export interface ApiRole { id: string; code: string; name: string }

interface Page<T> { total: number; limit: number; offset: number; items?: T[]; [key: string]: unknown }

/** Reads every page of a list route (the API caps a page at 200). */
async function readAll<T>(path: string, key: string, query: Query = {}): Promise<T[]> {
  const out: T[] = [];
  const limit = 200;
  for (let offset = 0; offset < 100_000; offset += limit) {
    const page = await request<Page<T>>('GET', path, { query: { ...query, limit, offset } });
    const rows = (page[key] as T[] | undefined) ?? [];
    out.push(...rows);
    if (out.length >= page.total || rows.length === 0) break;
  }
  return out;
}

export const listFacilities = () => readAll<ApiFacility>('/facilities', 'facilities');
export const listUsers = () => readAll<ApiUser>('/users', 'users');
export const listRoles = async () => (await request<{ roles: ApiRole[] }>('GET', '/roles')).roles;

// ---- Sessions and the audit log (UC-ASS-04, UC-OSO-01) ----

/** One live session, as GET /sessions lists it. */
export interface ApiSession {
  id: string;
  userId: string;
  email: string;
  serviceCode: string | null;
  createdAt: string;
  lastSeenAt: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
  clientIp: string | null;
  userAgent: string | null;
}

/** One audit record, as GET /audit returns it (field names follow the audit store). */
export interface ApiAuditRecord {
  record_id: string;
  occurred_at: string;
  use_case_code: string | null;
  action: string;
  outcome: 'Success' | 'Denied' | 'Failure';
  actor: { type: 'User' | 'Service' | 'System'; id: string | null; code?: string | null };
  target: { type: string; id: string | null } | null;
  facility_id: string | null;
  reason?: string;
  client?: { ip: string | null; user_agent: string | null };
  severity?: 'critical' | 'high' | 'medium' | 'low' | 'info';
  wah_group?: string | null;
}

/** A module from GET /modules. `facilityCounts` is given to a Super Admin only; a Facility Admin gets `statusAtFacility` for their own facility. */
export interface ApiModule {
  id: string; code: string; name: string; serviceCode: string; active: boolean;
  facilityCounts: { Enabled: number; Disabled: number; Removed: number; ConfigFailed: number } | null;
  statusAtFacility: string | null;
  pendingRequestId: string | null;
}

/**
 * Turns a module on or off at every facility (Super Admin only, UC-FMG-03). Turning it off needs a reason. The server refuses when nothing would change
 * (reason StatusUnchanged), and it records the change in the audit log.
 */
export const setModuleAvailability = (moduleId: string, status: 'Enabled' | 'Disabled', reason?: string) =>
  request<{ changedFacilityIds: string[] }>('PUT', `/modules/${encodeURIComponent(moduleId)}/availability`, { body: { allFacilities: true, status, ...(reason ? { reason } : {}) } });

/** Facility writes (Super Admin): onboard (UC-FMG-01) and update information (UC-FMG-02). */
export const createFacilityApi = (body: Record<string, unknown>) => request<{ facilityId: string; code: string }>('POST', '/facilities', { body });
export const updateFacilityApi = (facilityId: string, body: Record<string, unknown>) => request<{ facilityId: string }>('PATCH', `/facilities/${encodeURIComponent(facilityId)}`, { body });
/** Account status (UC-IAL-02): Active, Inactive or Deactivated, always with a reason. Deactivating ends the person's sessions. */
export const setUserStatusApi = (userId: string, status: 'Active' | 'Inactive' | 'Deactivated', reason: string) =>
  request<unknown>('PATCH', `/users/${encodeURIComponent(userId)}/status`, { body: { status, reason } });
/** Sends the activation link again to a Pending Activation account (UC-IAL-01). */
export const resendActivationApi = (userId: string) => request<unknown>('POST', `/users/${encodeURIComponent(userId)}/activation-link`, { body: {} });
/** Onboards one person at a facility with a role (UC-AGA-09); creates the account or reuses an existing one. */
export const onboardUserApi = (body: Record<string, unknown>) => request<unknown>('POST', '/users', { body });

const FIELD_NAMES: Record<string, string> = {
  middleName: 'middle name (the server still requires one)', sex: 'sex (the server accepts only the values it lists, so "Prefer not to say" may not be allowed yet)',
  lastName: 'last name', firstName: 'first name', birthday: 'birthday', email: 'email', phone: 'phone number', designation: 'designation', employer: 'employer', facilityId: 'facility', roleId: 'role',
};

/** What a refused write says, in plain words. Falls back to describeError. */
export function describeWriteError(e: unknown): string {
  if (!(e instanceof ApiError)) return describeError(e);
  switch (e.reason ?? e.code) {
    case 'DohCodeTaken': return 'Another facility already has this DOH code.';
    case 'FacilityCodeTaken': return 'A facility with this code already exists.';
    case 'PhilhealthAccreditationRequired': return 'This facility type needs a PhilHealth accreditation.';
    case 'NothingChanged': case 'NothingToChange': return 'You have not changed any information, so there is nothing to save.';
    case 'RequiredFieldCannotBeCleared': return 'A required field cannot be left empty.';
    case 'StatusUnchanged': return 'The account is already in that status.';
    case 'WrongFacility': case 'Forbidden': return 'Your role cannot do that at this facility.';
    case 'InvalidInput': case 'InvalidRequest': return e.fields?.length ? `The server did not accept: ${e.fields.map((f) => FIELD_NAMES[f] ?? f).join(', ')}. Go back, check ${e.fields.length === 1 ? 'it' : 'them'} and try again.` : 'The server did not accept what you entered. Go back, check it and try again.';
    default: {
      const plain = describeError(e, '');
      if (plain !== '') return plain;
      // A code the screens do not know: say what the server said, so the problem can be found.
      const said = [e.reason ?? e.code, e.detail].filter(Boolean).join(': ');
      return `The server refused this (HTTP ${e.status}${said ? `, ${said}` : ''}). Check what you entered, or tell the backend team this message.`;
    }
  }
}

export async function listModules(): Promise<ApiModule[]> {
  const body = await request<{ modules?: ApiModule[] }>('GET', '/modules');
  return body.modules ?? [];
}

export async function listSessions(): Promise<ApiSession[]> {
  const body = await request<ApiSession[] | { sessions?: ApiSession[] }>('GET', '/sessions', { query: { limit: 500 } });
  return Array.isArray(body) ? body : body.sessions ?? [];
}

/** Ends someone else's session. The server refuses an ended, missing or out-of-scope session. */
export const terminateSession = (sessionId: string, reason?: string) =>
  request<{ sessionId: string; userId: string }>('POST', `/sessions/${encodeURIComponent(sessionId)}/terminate`, { body: reason ? { reason } : {} });

/** One page of the newest audit records (the API's default window is the last 7 days). Every call is itself recorded in the audit log, so read one page at a time. */
export async function listAudit(cursor?: string): Promise<{ records: ApiAuditRecord[]; nextCursor: string | null }> {
  const page = await request<{ audit?: { records?: ApiAuditRecord[]; nextCursor?: string | null } }>('GET', '/audit', { query: { limit: 200, cursor } });
  return { records: page.audit?.records ?? [], nextCursor: page.audit?.nextCursor ?? null };
}

/** The message a person sees for an API error. Codes the screens do not know fall back to a plain sentence. */
export function describeError(e: unknown, fallback = 'Something went wrong. Try again in a moment.'): string {
  if (!(e instanceof ApiError)) return fallback;
  switch (e.code) {
    case 'NetworkError': return 'We could not reach the server. Check your connection and try again.';
    case 'ApiNotConfigured': return 'The server address is not set for this site.';
    case 'InvalidCredentials': return 'That email or password is not right.';
    case 'AccountLocked': return e.retryAfterSeconds ? `Too many wrong passwords. Try again in ${e.retryAfterSeconds} seconds.` : 'Too many wrong passwords. Try again shortly.';
    case 'RateLimited': return 'Too many attempts. Wait a moment and try again.';
    case 'Unauthenticated': return 'Your session ended. Sign in again.';
    case 'Forbidden': return 'Your role cannot do that.';
    case 'InvalidCode': return e.attemptsLeft !== undefined ? `That code is not right. ${e.attemptsLeft} ${e.attemptsLeft === 1 ? 'try' : 'tries'} left.` : 'That code is not right.';
    case 'CodeExpired': return 'That code has expired. Send a new code.';
    case 'ChallengeNotFound': case 'TooManyCodeAttempts': return 'This sign-in was cancelled. Enter your email and password again.';
    case 'NoPortalAccess': return 'WAHrden is for WAH administrators. Sign in through your WAH app instead.';
    case 'InvalidRequest': return e.fields?.length ? `Check these fields: ${e.fields.join(', ')}.` : 'Check what you entered and try again.';
    default: return fallback;
  }
}
