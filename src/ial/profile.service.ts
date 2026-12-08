import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../common/audit/audit.service';
import { findLiveSession } from '../common/auth/live-session';
import { verifyServiceCredential } from '../common/auth/service-credentials';
import { hashSessionToken } from '../common/auth/session-token';
import { DATABASE, type Database } from '../common/database/database';
import { forbidden, invalid, UseCaseError } from '../common/use-case/errors';
import { parseInput, runUseCase, uuid } from '../common/use-case/run-use-case';

/**
 * A participating app (WAH4C / WAH4H / WAH4PCE) calling on behalf of its signed-in user.
 * `updateOwnProfileViaService` authenticates the service with its `service_api_credentials`
 * (client id + hashed secret) and the user's session token, then calls `updateOwnProfile`.
 */
export interface ServiceOnBehalfCaller {
  serviceId: string;
  userId: string;
  sessionId: string;
}

/**
 * TODO(profile-fields): INTERIM self-editable fields. `license_number` is deliberately NOT
 * self-editable (it identifies a licensed professional; conservative choice until decided).
 */
const SELF_EDITABLE = ['profession', 'specialty', 'contactNumber'] as const;
const optionalText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
export const profileSchema = z
  .object({
    profession: optionalText(120),
    specialty: optionalText(120),
    contactNumber: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{7,15}$/)
      .nullable()
      .optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'NoFieldsToUpdate' });

export interface OwnProfile {
  profession: string | null;
  specialty: string | null;
  contactNumber: string | null;
  licenseNumber: string | null;
}

@Injectable()
export class ProfileService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-IAL-03 Update Own Profile. Actor: WAH Service User, through WAH4C / WAH4H / WAH4PCE
   * (supporting actors). The user's session must be live and belong to the calling service.
   *
   * Only the permitted self-service profile fields may change. Any attempt to touch credentials,
   * account status, roles, permissions, facility access, modules or any other field rejects the
   * whole request (`FieldNotSelfEditable`, field names only) and is audited Denied.
   */
  updateOwnProfile(caller: ServiceOnBehalfCaller, input: unknown): Promise<OwnProfile> {
    return runUseCase<OwnProfile>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-IAL-03',
        action: 'UpdateOwnProfile',
        actor: { type: 'User', id: caller.userId },
        target: { type: 'user_professional_profile', id: caller.userId, via_service_id: caller.serviceId },
      },
      async (tx) => {
        const parsedCaller = z.object({ serviceId: uuid(), userId: uuid(), sessionId: uuid() }).safeParse(caller);
        if (!parsedCaller.success) throw new UseCaseError('Unauthenticated', 'InvalidOrExpiredSession');
        const service = await tx.selectFrom('participating_services').select('active').where('id', '=', caller.serviceId).executeTakeFirst();
        if (!service?.active) throw new UseCaseError('Unauthenticated', 'UnknownOrInactiveService');
        const live = await findLiveSession(tx, { sessionId: caller.sessionId, userId: caller.userId });
        if (!live) throw new UseCaseError('Unauthenticated', 'InvalidOrExpiredSession');
        if (live.principal.serviceId !== caller.serviceId) throw forbidden('SessionNotFromThisService');

        if (input && typeof input === 'object' && !Array.isArray(input)) {
          const extra = Object.keys(input).filter((k) => !(SELF_EDITABLE as readonly string[]).includes(k));
          if (extra.length) throw invalid('FieldNotSelfEditable', extra);
        }
        const cmd = parseInput(profileSchema, input);
        const changes = {
          ...(cmd.profession !== undefined ? { profession: cmd.profession } : {}),
          ...(cmd.specialty !== undefined ? { specialty: cmd.specialty } : {}),
          ...(cmd.contactNumber !== undefined ? { contact_number: cmd.contactNumber } : {}),
        };

        const before = await tx
          .selectFrom('user_professional_profiles')
          .select(['profession', 'specialty', 'contact_number', 'license_number'])
          .where('user_id', '=', caller.userId)
          .forUpdate()
          .executeTakeFirst();
        const after = await tx
          .insertInto('user_professional_profiles')
          .values({ user_id: caller.userId, ...changes, updated_via_service_id: caller.serviceId })
          .onConflict((oc) =>
            oc.column('user_id').doUpdateSet({ ...changes, updated_via_service_id: caller.serviceId, updated_at: sql`now()` }),
          )
          .returning(['profession', 'specialty', 'contact_number', 'license_number'])
          .executeTakeFirstOrThrow();

        return {
          result: {
            profession: after.profession,
            specialty: after.specialty,
            contactNumber: after.contact_number,
            licenseNumber: after.license_number,
          },
          audit: {
            target: { type: 'user_professional_profile', id: caller.userId, via_service_id: caller.serviceId },
            session_id: caller.sessionId,
            before: before ?? null,
            after,
          },
        };
      },
    );
  }

  /**
   * UC-IAL-03 over HTTP: the participating app presents its client credentials and its signed-in
   * user's session token. A bad credential or token is refused with Unauthenticated and audited
   * Denied (CLAUDE.md section 7); then `updateOwnProfile` re-checks everything in its transaction.
   */
  async updateOwnProfileViaService(
    credentials: { clientId: string; clientSecret: string },
    sessionToken: string,
    input: unknown,
    client?: { ip: string | null; userAgent: string | null },
  ): Promise<OwnProfile> {
    const service = await verifyServiceCredential(this.db, credentials.clientId, credentials.clientSecret);
    const refuse = async (reason: string, actor: { type: 'User' | 'Service'; id: string | null; code?: string | null }) => {
      await this.audit.recordDirect({
        occurred_at: new Date(),
        use_case_code: 'UC-IAL-03',
        action: 'UpdateOwnProfile',
        outcome: 'Denied',
        actor,
        target: { type: 'user_professional_profile', id: null },
        facility_id: null,
        session_id: null,
        request_id: null,
        before: null,
        after: null,
        reason,
        client: client ? { ip: client.ip, user_agent: client.userAgent } : undefined,
      });
      return new UseCaseError('Unauthenticated', reason);
    };
    if (!service) throw await refuse('InvalidServiceCredentials', { type: 'Service', id: null });
    const live = /^[A-Za-z0-9_-]{43}$/.test(sessionToken) ? await findLiveSession(this.db, { tokenHash: hashSessionToken(sessionToken) }) : null;
    if (!live) throw await refuse('InvalidOrExpiredSession', { type: 'Service', id: service.serviceId, code: service.serviceCode });
    return this.updateOwnProfile({ serviceId: service.serviceId, userId: live.principal.userId, sessionId: live.principal.sessionId }, input);
  }
}
