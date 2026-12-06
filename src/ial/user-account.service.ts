import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../common/use-case/caller';
import { conflict, forbidden, notFound } from '../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../common/use-case/run-use-case';

const text = (max: number) => z.string().trim().min(1).max(max);
const phone = z.string().trim().regex(/^\+?[0-9]{7,15}$/);

const createSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).email(),
    displayName: text(200),
    /** Recovery channel (UC-ASS-02 by SMS). Email is always a recovery channel. */
    mobileNumber: phone.optional(),
    /** Professional profile (C6: set at creation only; later self-edits go through UC-IAL-03). */
    profile: z
      .object({ profession: text(120).optional(), licenseNumber: text(60).optional(), specialty: text(120).optional(), contactNumber: phone.optional() })
      .strict()
      .optional(),
    /** Links the account to an Approved / ModifiedApproved onboarding request. Central Administrators only. */
    sourceRequestId: uuid().optional(),
  })
  .strict();

export interface UserAccountCreated {
  userId: string;
  email: string;
  /**
   * Always true: no password is set at creation. The person sets their first password themselves
   * through the UC-ASS-02 recovery flow (one-time code to their email or mobile number).
   */
  credentialSetupRequired: true;
}

@Injectable()
export class UserAccountService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-IAL-01 Create User Account. Actors: WAH Central Administrator, and a Facility Administrator
   * for their own facility (decision 14 / C10), through this same method.
   *
   * Creates the identity (email, display name, mobile recovery channel) and, optionally, the
   * professional profile, in one transaction. The account starts Active with NO credential: nobody
   * ever chooses or sees another person's password, and the user sets the first one through
   * UC-ASS-02 (OTP to their own email or mobile). Accepted by the project owner as the interim
   * approach (6 Dec 2026); TODO(initial-credential): confirm with the lead developers.
   * Creating an account grants no access anywhere: facility access is UC-AGA-02.
   *
   * Facility Administrator caller: their facility (from their scope) is recorded on the audit
   * record; they cannot use `sourceRequestId` (fulfilment is a Central step, as in UC-AGA-02).
   *
   * With `sourceRequestId`: the request must be an Onboarding request that is Approved or
   * ModifiedApproved, not yet fulfilled, whose included CreateUser item proposes this email.
   * The request is completed (fulfilled_at / fulfilled_by, once) by the UC-AGA-02 call that
   * assigns the new account at the facility with the approved items, so an onboarding request is
   * only marked fulfilled when both the account and its access exist.
   * TODO(open-question): confirm that split with the lead developers.
   *
   * TODO(C6): linking WAH4C / WAH4H / WAH4PCE accounts at creation has no table in the ERD yet.
   * TODO(open-question): a Facility Administrator learns that an email is taken (EmailTaken); how
   * existing people are found without leaking other facilities' data is still open (section 8).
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

        // Unique, case-insensitive (citext). ON CONFLICT keeps a concurrent duplicate a clean Conflict.
        const user = await tx
          .insertInto('users')
          .values({ email: cmd.email, display_name: cmd.displayName, mobile_number: cmd.mobileNumber ?? null, created_by: actor.userId })
          .onConflict((oc) => oc.column('email').doNothing())
          .returning(['id', 'email', 'display_name', 'mobile_number', 'status', 'created_at'])
          .executeTakeFirst();
        if (!user) throw conflict('EmailTaken');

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

        return {
          result: { userId: user.id, email: user.email, credentialSetupRequired: true },
          audit: {
            target: { type: 'user', id: user.id },
            facility_id: facilityId ?? requestFacility,
            session_id: actor.sessionId,
            request_id: cmd.sourceRequestId ?? null,
            before: null,
            after: { ...user, profile, credential: 'NotSet' },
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
