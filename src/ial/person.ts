import { sql } from 'kysely';
import { z } from 'zod';
import type { Tx } from '../common/database/database';
import { newSessionToken } from '../common/auth/session-token';
import { conflict } from '../common/use-case/errors';
import type { ActivationDelivery } from './activation-delivery';

/**
 * The person fields of the client's user creation form (frontend CreateUserInput) and the pieces
 * UC-IAL-01 and UC-AGA-08 / UC-AGA-09 share: insert a Pending Activation account, record the
 * DPS / TAC acceptance, and issue its activation link.
 */

/**
 * TODO(activation-ttl): the frontend says only that the link "expires". INTERIM 72 hours; confirm
 * with the lead developers.
 */
export const ACTIVATION_LINK_TTL_HOURS = 72;

const name = z.string().trim().min(1).max(100);
const text = (max: number) => z.string().trim().min(1).max(max);
/** Mobile or landline; spaces, dashes and brackets are dropped before checking. */
export const phoneNumber = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s()-]/g, ''))
  .pipe(z.string().regex(/^\+?[0-9]{7,15}$/));
/** YYYY-MM-DD, a real date, not in the future, not before 1900. */
export const birthday = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= '1900-01-01' && d.getTime() <= Date.now();
  }, 'InvalidBirthday');
export const sex = z.enum(['Female', 'Male']);
export const personalEmail = z.string().trim().toLowerCase().max(254).email();

/** The client's form: every field required (frontend CreateUserDialog / batch template). */
export const personFields = {
  lastName: name,
  firstName: name,
  middleName: name,
  sex,
  birthday,
  email: personalEmail,
  phone: phoneNumber,
  designation: text(120),
  employer: text(200),
};

export interface PersonInput {
  email: string;
  displayName: string;
  lastName?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  sex?: 'Female' | 'Male' | null;
  birthday?: string | null;
  phone?: string | null;
  designation?: string | null;
  employer?: string | null;
}

/** "First Middle Last", the display_name kept for existing readers. */
export const displayNameOf = (p: { firstName: string; middleName?: string | null; lastName: string }): string =>
  [p.firstName, p.middleName, p.lastName].filter((x): x is string => !!x && x.trim() !== '').join(' ');

/** Inserts a Pending Activation account; Conflict EmailTaken if the email exists (citext, race-safe). */
export async function insertPendingUser(tx: Tx, p: PersonInput, createdBy: string) {
  const user = await tx
    .insertInto('users')
    .values({
      email: p.email,
      display_name: p.displayName,
      status: 'PendingActivation',
      last_name: p.lastName ?? null,
      first_name: p.firstName ?? null,
      middle_name: p.middleName ?? null,
      sex: p.sex ?? null,
      birth_date: p.birthday ?? null,
      mobile_number: p.phone ?? null,
      designation: p.designation ?? null,
      employer: p.employer ?? null,
      created_by: createdBy,
    })
    .onConflict((oc) => oc.column('email').doNothing())
    .returning(['id', 'email', 'display_name', 'status', 'created_at'])
    .executeTakeFirst();
  if (!user) throw conflict('EmailTaken');
  return user;
}

/** Records that the person accepted the Data Privacy Statement and the Terms and Conditions. */
export async function recordPolicyAcceptance(tx: Tx, userId: string, recordedBy: string): Promise<void> {
  await tx
    .insertInto('policy_acceptances')
    .values([
      { user_id: userId, document: 'DataPrivacyStatement', recorded_by: recordedBy },
      { user_id: userId, document: 'TermsAndConditions', recorded_by: recordedBy },
    ])
    .execute();
}

export interface IssuedLink {
  id: string;
  userId: string;
  sentTo: string;
  token: string;
  expiresAt: Date;
  resendCount: number;
}

/** Creates an open activation link (only the hash is stored); the caller then delivers it. */
export async function createActivationLink(
  tx: Tx,
  a: { userId: string; sentTo: string; createdBy: string | null; resendCount?: number },
): Promise<IssuedLink> {
  const { token, tokenHash } = newSessionToken();
  const row = await tx
    .insertInto('account_activation_links')
    .values({
      user_id: a.userId,
      token_hash: tokenHash,
      sent_to: a.sentTo,
      resend_count: a.resendCount ?? 0,
      created_by: a.createdBy,
      expires_at: sql`now() + make_interval(hours => ${ACTIVATION_LINK_TTL_HOURS})`,
    })
    .returning(['id', 'expires_at'])
    .executeTakeFirstOrThrow();
  return { id: row.id, userId: a.userId, sentTo: a.sentTo, token, expiresAt: row.expires_at, resendCount: a.resendCount ?? 0 };
}

/**
 * Sends the link and records the result. A failed send is not an error: the link is marked
 * `Failed`, the account stays Pending Activation, and an administrator can resend it.
 */
export async function deliverActivationLink(tx: Tx, delivery: ActivationDelivery, link: IssuedLink): Promise<'Sent' | 'Failed'> {
  let result: 'Sent' | 'Failed' = 'Sent';
  try {
    await delivery.send({ to: link.sentTo, token: link.token, expiresAt: link.expiresAt, resendCount: link.resendCount });
  } catch {
    result = 'Failed';
  }
  await tx.updateTable('account_activation_links').set({ email_result: result }).where('id', '=', link.id).execute();
  return result;
}
