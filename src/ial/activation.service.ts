import { Inject, Injectable } from '@nestjs/common';
import { hash } from 'argon2';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { ARGON2_OPTIONS, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '../common/auth/password-policy';
import { hashSessionToken } from '../common/auth/session-token';
import { DATABASE, type Database, type Tx } from '../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { conflict, forbidden, notFound } from '../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../common/use-case/run-use-case';
import { ACTIVATION_DELIVERY, type ActivationDelivery, maskEmail } from './activation-delivery';
import { createActivationLink, deliverActivationLink } from './person';

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const resendSchema = z.object({ userId: uuid() }).strict();
export const openSchema = z.object({ token }).strict();
export const activateSchema = z.object({ token, newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH) }).strict();

type Client = { ip: string | null; userAgent: string | null };

export interface ActivationResent {
  userId: string;
  activationEmail: 'Sent' | 'Failed';
  expiresAt: Date;
  resendCount: number;
}

/**
 * Account activation (frontend, UCDFD v10.7): a new account stays Pending Activation until the
 * person opens the one-time link from their personal email and sets their own password.
 *
 * The repository's UCD v10.4 has no activation use case, so these are recorded as part of
 * UC-IAL-01 Create User Account (the frontend audits "Resent the activation link" as UC-IAL-01).
 * TODO(activation-uc): confirm the use-case code for opening the link and activating.
 *
 * Link expiry needs no job: an expired link simply stops working (checked on open and activate)
 * and the account stays Pending Activation until an administrator resends a link.
 */
@Injectable()
export class ActivationService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(ACTIVATION_DELIVERY) private readonly delivery: ActivationDelivery,
  ) {}

  /**
   * UC-IAL-01, resend the activation link. Actors: Super Admin (any account), Facility Admin (an
   * account with access at their own facility). Only for a Pending Activation account. The open
   * link is superseded (stops working) and a new one is sent; the result (Sent / Failed) is kept.
   */
  resendActivationLink(caller: UserCaller, input: unknown): Promise<ActivationResent> {
    return runUseCase<ActivationResent>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-IAL-01',
        action: 'ResendActivationLink',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'user', id: rawId(input, 'userId') },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const facilityId = kind === 'FacilityAdministrator' ? actor.adminFacilityId! : null;
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        const cmd = parseInput(resendSchema, input);
        if (facilityId) await requireAffiliatedAt(tx, cmd.userId, facilityId);
        const user = await tx.selectFrom('users').select(['id', 'email', 'status']).where('id', '=', cmd.userId).forUpdate().executeTakeFirst();
        if (!user) throw notFound('UserNotFound');
        if (user.status !== 'PendingActivation') throw conflict('AccountNotPendingActivation');

        const previous = await tx
          .updateTable('account_activation_links')
          .set({ superseded_at: sql`now()` })
          .where('user_id', '=', user.id)
          .where('used_at', 'is', null)
          .where('superseded_at', 'is', null)
          .returning(['id', 'resend_count'])
          .executeTakeFirst();
        const last = await tx
          .selectFrom('account_activation_links')
          .select(sql<number>`coalesce(max(resend_count), -1)::int`.as('n'))
          .where('user_id', '=', user.id)
          .executeTakeFirstOrThrow();
        const link = await createActivationLink(tx, { userId: user.id, sentTo: user.email, createdBy: actor.userId, resendCount: last.n + 1 });
        const activationEmail = await deliverActivationLink(tx, this.delivery, link);
        return {
          result: { userId: user.id, activationEmail, expiresAt: link.expiresAt, resendCount: link.resendCount },
          audit: {
            target: { type: 'user', id: user.id },
            facility_id: facilityId,
            session_id: actor.sessionId,
            before: { open_link_id: previous?.id ?? null },
            after: { link_id: link.id, resend_count: link.resendCount, email_result: activationEmail, sent_to: maskEmail(link.sentTo), expires_at: link.expiresAt },
          },
        };
      },
    );
  }

  /**
   * UC-IAL-01, the person opens their activation link (not signed in). Answers whether the link
   * can still be used, with the masked address and expiry for the "set your password" page.
   * Unknown, used, superseded and expired links all get the same `InvalidOrExpiredLink`.
   * A successful open changes nothing and writes no audit record; refusals are audited.
   */
  openActivationLink(input: unknown, client?: Client): Promise<{ email: string; expiresAt: Date }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-IAL-01', action: 'OpenActivationLink', actor: { type: 'User', id: null }, client, target: { type: 'activation_link', id: null } },
      async (tx, ctx) => {
        const cmd = parseInput(openSchema, input);
        const link = await findOpenLink(tx, cmd.token, false);
        ctx.setActor({ type: 'User', id: link.user_id });
        return { readOnly: { email: maskEmail(link.sent_to), expiresAt: link.expires_at } };
      },
    );
  }

  /**
   * UC-IAL-01, the person sets their own password with the link (not signed in). Single use: the
   * link is marked used, the argon2id hash stored, and the account becomes Active. The person then
   * signs in normally (UC-ASS-03). Same `InvalidOrExpiredLink` for every unusable link.
   */
  activateAccount(input: unknown, client?: Client): Promise<{ userId: string }> {
    return runUseCase<{ userId: string }>(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-IAL-01', action: 'ActivateAccount', actor: { type: 'User', id: null }, client, target: { type: 'activation_link', id: null } },
      async (tx, ctx) => {
        const cmd = parseInput(activateSchema, input);
        const link = await findOpenLink(tx, cmd.token, true);
        ctx.setActor({ type: 'User', id: link.user_id });
        ctx.setTarget({ type: 'user', id: link.user_id });
        await tx.updateTable('account_activation_links').set({ used_at: sql`now()` }).where('id', '=', link.id).execute();
        await tx
          .insertInto('user_credentials')
          .values({ user_id: link.user_id, password_hash: await hash(cmd.newPassword, ARGON2_OPTIONS) })
          .onConflict((oc) => oc.column('user_id').doNothing())
          .execute();
        const after = await tx
          .updateTable('users')
          .set({ status: 'Active', status_changed_at: sql`now()`, status_changed_by: link.user_id, updated_at: sql`now()` })
          .where('id', '=', link.user_id)
          .where('status', '=', 'PendingActivation')
          .returning(['id', 'status', 'status_changed_at'])
          .executeTakeFirst();
        if (!after) throw forbidden('InvalidOrExpiredLink');
        return {
          result: { userId: link.user_id },
          audit: { target: { type: 'user', id: link.user_id }, before: { status: 'PendingActivation' }, after: { ...after, link_id: link.id, credential: 'Set' } },
        };
      },
    );
  }
}

/** An open (unused, not superseded, unexpired) link of a Pending Activation account, else Forbidden. */
async function findOpenLink(tx: Tx, token: string, lock: boolean) {
  let q = tx
    .selectFrom('account_activation_links as l')
    .innerJoin('users as u', 'u.id', 'l.user_id')
    .select(['l.id', 'l.user_id', 'l.sent_to', 'l.expires_at', 'u.status'])
    .select(sql<boolean>`l.used_at IS NULL AND l.superseded_at IS NULL AND l.expires_at > now()`.as('open'))
    .where('l.token_hash', '=', hashSessionToken(token));
  if (lock) q = q.forUpdate('l');
  const link = await q.executeTakeFirst();
  if (!link || !link.open || link.status !== 'PendingActivation') throw forbidden('InvalidOrExpiredLink');
  return link;
}

/** A Facility Admin may act only on people with live access at their own facility. */
export async function requireAffiliatedAt(tx: Tx, userId: string, facilityId: string): Promise<void> {
  const row = await tx
    .selectFrom('user_facilities')
    .select('id')
    .where('user_id', '=', userId)
    .where('facility_id', '=', facilityId)
    .where('status', '=', 'Active')
    .executeTakeFirst();
  // Same answer whether or not the user exists, so other facilities' people are not revealed.
  if (!row) throw forbidden('UserNotAtYourFacility');
}
