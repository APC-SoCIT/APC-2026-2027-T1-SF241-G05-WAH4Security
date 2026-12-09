import { FACILITIES, ROLES } from './data';
import type { CreateUserInput, UserAccount } from './types';

/**
 * Helpers for onboarding people (UCDFD v10.7, UC-AGA-08 batch and UC-AGA-09 individual).
 *
 * The real batch file is a workbook with one worksheet per role category. The prototype has no spreadsheet reader, so it uses a CSV with the
 * same employee fields and a Role column instead. Say so in the UI.
 */

/**
 * Stand-in for sending the one-time activation link. There is no mail server in the prototype, so an address ending in .invalid or containing
 * "bounce" shows the delivery-failure state the use cases describe. Every other address succeeds.
 */
export function activationResult(email: string): 'sent' | 'failed' {
  const e = email.trim().toLowerCase();
  return e.endsWith('.invalid') || e.includes('bounce') ? 'failed' : 'sent';
}

/** Suffix is required (write None when there is none). Middle name, Preferred name and Employment status are optional; Employee ID is required (the client has not given the employment status values). */
export const TEMPLATE_HEADERS = ['Last name', 'First name', 'Middle name', 'Suffix', 'Sex', 'Birthday', 'Personal email', 'Number', 'Designation', 'Employer', 'Employee ID', 'Preferred name', 'Employment status', 'Role'];
export const SUFFIXES = ['None', 'Jr.', 'Sr.', 'II', 'III', 'IV', 'V'];
export const SEX_CHOICES = ['Female', 'Male', 'Prefer not to say'];
/** DUMMY list for now: the client has not given the official list of designations. */
export const DESIGNATIONS = ['Physician', 'Nurse', 'Midwife', 'Dentist', 'Medical Technologist', 'Pharmacist', 'Medical Health Officer', 'Encoder', 'Administrative Staff'];

/**
 * Checks a Philippine phone number: a mobile (09XX XXX XXXX or +63 9XX XXX XXXX) or a landline (area code then 7 or 8 digits, 10 digits with the leading 0).
 * Spaces, dashes, dots and brackets are ignored. Returns a message, or '' when it is fine.
 */
export function phoneProblem(raw: string): string {
  const x = raw.trim();
  if (x === '') return 'Enter a phone number.';
  if (/[^\d\s\-().+]/.test(x)) return 'Use digits only. Spaces, dashes and a leading + are fine.';
  const d = x.replace(/[\s\-().]/g, '');
  if (/^(09|\+639)\d{9}$/.test(d) || /^(0|\+63)[2-8]\d{8}$/.test(d)) return '';
  return 'Enter a valid Philippine number: a mobile like 0917 123 4567 or +63 917 123 4567, or a landline like (02) 8123 4567.';
}

/** The birthday must be a real date, not in the future and not before 1900. */
export function birthdayProblem(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return 'Pick the birthday from the calendar.';
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // Plain number checks only, so no time zone can change the answer.
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (mo < 1 || mo > 12 || d < 1 || d > (days ?? 0)) return 'That date does not exist.';
  const t = new Date();
  const today = t.getFullYear() * 10000 + (t.getMonth() + 1) * 100 + t.getDate();
  const value = y * 10000 + mo * 100 + d;
  if (value > today) return 'The birthday cannot be in the future.';
  if (y < 1900) return 'Enter a birthday from 1900 onward.';
  return '';
}

/** Roles a Facility Admin can give when onboarding ordinary facility users. */
export const batchRoles = (group: string) => ROLES.filter((r) => r.id !== 'supervisory' && r.id !== 'administrator' && r.groups.includes(group as 'wah4c'));

export const templateCsv = (): string => `${TEMPLATE_HEADERS.join(',')}\nDela Cruz,Juan,Santos,None,Male,1990-01-31,juan.delacruz@personal.example,09171234567,Nurse II,Example Employer,EMP-0001,Johnny,,Nurse\n`;

const SAMPLE_VALID = [
  ['Lim', 'Ana', 'Cruz', 'Female', '1990-02-03', 'ana.lim@personal.example', '09171112222', 'Nurse II', 'Example Employer', 'Nurse'],
  ['Ramos', 'Paolo', 'Dy', 'Male', '1988-07-19', 'paolo.ramos@personal.example', '09173334444', 'Medical Technologist', 'Example Employer', 'Medical Technologist'],
  ['Reyes', 'Ana', 'Lopez', 'Female', '1992-11-02', 'a.reyes@wah.com', '09175556666', 'Nurse', 'Marikina', 'Encoder'],
];
const SAMPLE_ERRORS = [
  ['Torres', 'Beth', 'Go', 'Female', '1991-04-05', 'beth.torres@personal.example', '09170001111', 'Pharmacist', 'Example Employer', 'Pharmacy'],
  ['Uy', 'Carlo', '', 'Male', '1989-09-09', 'carlo.uy@personal.example', '12345', 'Nurse', 'Example Employer', 'Nurse'],
  ['Ong', 'Dina', 'Chua', 'Female', '1993-12-12', 'dina.ong@personal', '09170003333', 'Nurse', 'Example Employer', 'Nurse'],
  ['Ong', 'Dina', 'Chua', 'Female', '1993-12-12', 'beth.torres@personal.example', '09170003333', 'Nurse', 'Example Employer', 'Wizard'],
];
/** The sample rows above hold the original ten columns; this adds Suffix, an Employee ID and the two optional columns. */
const widen = (r: string[], i: number): string[] => [...r.slice(0, 3), 'None', ...r.slice(3, 9), `EMP-${String(i + 1).padStart(4, '0')}`, '', '', r[9] ?? ''];
const toCsv = (rows: string[][]) => [TEMPLATE_HEADERS, ...rows.map(widen)].map((r) => r.join(',')).join('\n') + '\n';
export const SAMPLE_VALID_CSV = toCsv(SAMPLE_VALID);
export const SAMPLE_ERROR_CSV = toCsv(SAMPLE_ERRORS);

/** Small CSV reader: handles quoted values with commas. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (line.trim() === '') continue;
    const cells: string[] = [];
    let cur = ''; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch; }
      else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    rows.push(cells);
  }
  return rows;
}

export type RowMatch = 'new' | 'reuse' | 'conflict';
export interface BatchRowResult {
  /** The line in the file, counting the header as line 1. */
  line: number;
  name: string;
  email: string;
  roleName: string;
  issues: string[];
  match: RowMatch | null;
  input: CreateUserInput | null;
}
export interface BatchValidation {
  /** Set when the file as a whole cannot be read (UC-AGA-08 EF-02). */
  structureIssue: string | null;
  rows: BatchRowResult[];
  valid: boolean;
}

const hasAccessAt = (u: UserAccount, facilityId: string) => u.facilityId === facilityId || (u.extraAccess ?? []).some((a) => a.facilityId === facilityId);
export { hasAccessAt };

/** Check a file the way UC-AGA-08 steps 2.2 to 3.2 describe: structure, entries, duplicates, accounts that already exist, and roles. */
export function validateBatch(csv: string, facilityId: string, users: UserAccount[]): BatchValidation {
  const facility = FACILITIES.find((f) => f.id === facilityId);
  const table = parseCsv(csv);
  if (!facility) return { structureIssue: 'Choose the facility first.', rows: [], valid: false };
  const header = table[0]?.map((h) => h.toLowerCase()) ?? [];
  const missing = TEMPLATE_HEADERS.filter((h) => !header.includes(h.toLowerCase()));
  if (table.length === 0 || missing.length > 0) {
    return { structureIssue: `This file does not match the template. ${missing.length > 0 ? `Missing columns: ${missing.join(', ')}.` : 'It is empty.'} Download the template and use it.`, rows: [], valid: false };
  }
  if (table.length === 1) return { structureIssue: 'The file has no employees in it.', rows: [], valid: false };
  const col = (row: string[], name: string) => row[header.indexOf(name.toLowerCase())]?.trim() ?? '';
  const roles = batchRoles(facility.group);
  const seen = new Map<string, number>();
  const rows: BatchRowResult[] = table.slice(1).map((cells, i) => {
    const issues: string[] = [];
    const get = (n: string) => col(cells, n);
    const required = ['Last name', 'First name', 'Suffix', 'Sex', 'Birthday', 'Personal email', 'Number', 'Designation', 'Employer', 'Employee ID', 'Role'];
    for (const r of required) if (get(r) === '') issues.push(`${r} is missing.`);
    const email = get('Personal email');
    if (email !== '' && !/^\S+@\S+\.\S+$/.test(email)) issues.push('The personal email is not a complete address.');
    if (get('Sex') !== '' && !SEX_CHOICES.some((c) => c.toLowerCase() === get('Sex').toLowerCase())) issues.push('Sex must be Female, Male or Prefer not to say.');
    if (get('Number') !== '') { const pp = phoneProblem(get('Number')); if (pp !== '') issues.push(pp); }
    if (get('Birthday') !== '') { const bp = birthdayProblem(get('Birthday')); if (bp !== '') issues.push(bp.replace('Pick the birthday from the calendar.', 'Write the birthday as YYYY-MM-DD.')); }
    const role = roles.find((r) => r.id === get('Role').toLowerCase() || r.name.toLowerCase() === get('Role').toLowerCase());
    if (get('Role') !== '' && !role) issues.push(`"${get('Role')}" is not a role this facility can give.`);
    const key = email.toLowerCase();
    let match: RowMatch | null = null;
    if (email !== '' && /^\S+@\S+\.\S+$/.test(email)) {
      if (seen.has(key)) { issues.push(`The same email appears on line ${seen.get(key)}. Each person needs a different one.`); }
      else seen.set(key, i + 2);
      const existing = users.find((u) => u.email.toLowerCase() === key);
      if (existing && hasAccessAt(existing, facilityId)) { match = 'conflict'; issues.push('This person already has access at this facility. Change it from their access page instead.'); }
      else match = existing ? 'reuse' : 'new';
    }
    const input: CreateUserInput | null = issues.length > 0 || !role ? null : {
      lastName: get('Last name'), firstName: get('First name'), middleName: get('Middle name'), suffix: get('Suffix'), preferredName: get('Preferred name'), employeeId: get('Employee ID'), employmentStatus: get('Employment status'), sex: get('Sex')[0].toUpperCase() + get('Sex').slice(1).toLowerCase(),
      birthday: get('Birthday'), email, phone: get('Number'), designation: get('Designation'), employer: get('Employer'),
      region: facility.region, province: facility.province, municipality: facility.city, facilityId, roleId: role.id, dps: true, tac: true,
    };
    return { line: i + 2, name: [get('First name'), get('Last name')].filter(Boolean).join(' ') || '(no name)', email, roleName: role?.name ?? get('Role'), issues, match, input };
  });
  return { structureIssue: null, rows, valid: rows.every((r) => r.issues.length === 0) };
}
