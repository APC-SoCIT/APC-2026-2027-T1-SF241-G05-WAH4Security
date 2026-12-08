import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { conflict, forbidden, notFound } from '../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../common/use-case/run-use-case';
import { ACTIVATION_DELIVERY, type ActivationDelivery, maskEmail } from './activation-delivery';
import { birthday, createActivationLink, deliverActivationLink, displayNameOf, insertPendingUser, phoneNumber, recordPolicyAcceptance, sex } from './person';

const text = (max: number) => z.string().trim().min(1).max(max);
const phone = z.string().trim().regex(/^\+?[0-9]{7,15}$/);
const nameOpt = z.string().trim().min(1).max(100).optional();

export const createSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).email(),
    /** Optional when first and last name are given (it is then "First Middle Last"). */
    displayName: text(200).optional(),
    /** The client's user creation form (frontend CreateUserInput); all optional here for compatibility. */
    lastName: nameOpt,
    firstName: nameOpt,
    middleName: nameOpt,
    sex: sex.optional(),
    birthday: birthday.optional(),
    designation: text(120).optional(),
    employer: text(200).optional(),
    /** Contact number; also the destination of the UC-ASS-02 Mobile channel. */
    mobileNumber: phoneNumber.optional(),
    /** The person accepted the Data Privacy Statement and the Terms and Conditions (DPS / TAC). */
    acceptedPolicies: z.literal(true).optional(),
    /** Professional profile (C6: set at creation only; later self-edits go through UC-IAL-03). */
    profile: z
      .object({ profession: text(120).optional(), licenseNumber: text(60).optional(), specialty: text(120).optional(), contactNumber: phone.optional() })
      .strict()
      .optional(),
    /** Links the account to an Approved / ModifiedApproved onboarding request. Central Administrators only. */
    sourceRequestId: uuid().optional(),
  })
  .strict()
  .refine((c) => c.displayName !== undefined || (c.firstName !== undefined && c.lastName !== undefined), {
    message: 'DisplayNameOrFirstAndLastName',
    path: ['displayName'],
  });

export interface UserAccountCreated {
  userId: string;
  email: string;
  /** Always PendingActivation: the person sets their own password from the activation link. */
  status: 'PendingActivation';
  /** Whether the activation link reached the personal email. Failed: resend it (resendActivationLink). */
  activationEmail: 'Sent' | 'Failed';
}

@Injectable()
export class UserAccountService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(ACTIVATION_DELIVERY) private readonly delivery: ActivationDelivery,
  ) {}

  /**
   * UC-IAL-01 Create User Account. Actors: Super Admin (WAH Central Administrator), and a Facility
   * Admin for their own facility (decision 14 / C10), through this same method.
   *
   * Creates the identity (email, names, sex, birthday, designation, employer, contact number) and,
   * optionally, the professional profile and the DPS / TAC acceptance, in one transaction. The
   * account starts **Pending Activation** with no credential (frontend, UCDFD v10.7): a one-time
   * activation link (72 h, single use, only its hash stored) is emailed to the person, who sets
   * their own password with it (ActivationService.activateAccount). A failed send does not undo the
   * account: the link is recorded as Failed and can be resent. Nobody ever chooses or sees another
   * person's password. Creating an account grants no access anywhere: facility access is UC-AGA-02
   * (or UC-AGA-09, which does both).
   *
   * Facility Administrator caller: their facility (from their scope) is recorded on the audit
   * record; they cannot use `sourceRequestId` (fulfilment is a Central step, as in UC-AGA-02).
   *
   * With `sourceRequestId`: the request must be an Onboarding request that is Approved or
   * ModifiedApproved, not yet fulfilled, whose included CreateUser item proposes this email.
   * The request is completed (fulfilled_at / fulfilled_by, once) by the UC-AGA-02 call that
   * assigns the new account at the facility with the approved items.
   *
   * TODO(C6): linking WAH4C / WAH4H / WAH4PCE accounts at creation has no table in the ERD yet.
   */
  createUserAccount(caller: UserCaller, input: unknown): Promise<UserAccountCreated> {
    return runUseCase<UserAccountCreated>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-IAL-01',
        action: 'CreateUserAccount',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'user', id: null },
      },
      async (tx, ctx) => {
        const actor = await loadActor(tx, caller);
        const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
        const facilityId = kind === 'FacilityAdministrator' ? actor.adminFacilityId! : null;
        ctx.setActor({ type: 'User', id: actor.userId }, facilityId);
        const cmd = parseInput(createSchema, input);
        ctx.setTarget({ type: 'user', id: null, email: cmd.email });

        let requestFacility: string | null = null;
        if (cmd.sourceRequestId) {
          if (kind === 'FacilityAdministrator') throw forbidden('FulfilmentIsCentralOnly');
          requestFacility = await this.checkRequest(tx, cmd.sourceRequestId, cmd.email);
          ctx.setActor({ type: 'User', id: actor.userId }, requestFacility);
        }

        const displayName = cmd.displayName ?? displayNameOf({ firstName: cmd.firstName!, middleName: cmd.middleName, lastName: cmd.lastName! });
        const user = await insertPendingUser(
          tx,
          { ...cmd, displayName, phone: cmd.mobileNumber ?? null },
          actor.userId,
        );
        if (cmd.acceptedPolicies) await recordPolicyAcceptance(tx, user.id, actor.userId);

        let profile = null;
        if (cmd.profile && Object.keys(cmd.profile).length) {
          if (cmd.profile.licenseNumber) {
            const taken = await tx.selectFrom('user_professional_profiles').select('user_id').where('license_number', '=', cmd.profile.licenseNumber).executeTakeFirst();
            if (taken) throw conflict('LicenseNumberTaken');
          }
          profile = await tx
            .insertInto('user_professional_profiles')
            .values({
              user_id: user.id,
              profession: cmd.profile.profession ?? null,
              license_number: cmd.profile.licenseNumber ?? null,
              specialty: cmd.profile.specialty ?? null,
              contact_number: cmd.profile.contactNumber ?? null,
            })
            .returning(['profession', 'license_number', 'specialty', 'contact_number'])
            .executeTakeFirstOrThrow();
        }

        // Last step, after every other write, so a refusal above never sends an email.
        const link = await createActivationLink(tx, { userId: user.id, sentTo: user.email, createdBy: actor.userId });
        const activationEmail = await deliverActivationLink(tx, this.delivery, link);

        return {
          result: { userId: user.id, email: user.email, status: 'PendingActivation', activationEmail },
          audit: {
            target: { type: 'user', id: user.id },
            facility_id: facilityId ?? requestFacility,
            session_id: actor.sessionId,
            request_id: cmd.sourceRequestId ?? null,
            before: null,
            after: {
              ...user,
              names: { last: cmd.lastName ?? null, first: cmd.firstName ?? null, middle: cmd.middleName ?? null },
              profile,
              policies_accepted: cmd.acceptedPolicies === true,
              credential: 'NotSet',
              activation_link: { id: link.id, expires_at: link.expiresAt, email_result: activationEmail, sent_to: maskEmail(link.sentTo) },
            },
          },
        };
      },
    );
  }

  /** Checks an onboarding request can be fulfilled by creating this account; returns its facility. */
  private async checkRequest(tx: Tx, requestId: string, email: string): Promise<string> {
    const req = await tx
      .selectFrom('access_requests')
      .select(['facility_id', 'request_type', 'status', 'fulfilled_at'])
      .where('id', '=', requestId)
      .forUpdate()
      .executeTakeFirst();
    if (!req) throw notFound('RequestNotFound');
    if (req.request_type !== 'Onboarding') throw forbidden('WrongRequestType');
    if (req.status !== 'Approved' && req.status !== 'ModifiedApproved') throw conflict('RequestNotApproved');
    if (req.fulfilled_at) throw conflict('RequestAlreadyFulfilled');
    const item = await tx
      .selectFrom('access_request_items')
      .select('proposed_email')
      .where('request_id', '=', requestId)
      .where('action', '=', 'CreateUser')
      .where('included', '=', true)
      .executeTakeFirst();
    if (!item || item.proposed_email?.toLowerCase() !== email) throw forbidden('RequestTargetMismatch');
    return req.facility_id;
  }
}
