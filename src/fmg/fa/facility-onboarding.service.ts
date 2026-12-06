import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict } from '../../common/use-case/errors';
import { parseInput, runUseCase } from '../../common/use-case/run-use-case';

/** Facility codes: upper-case letters, digits and dashes (e.g. `QC-HC-001`). Immutable once created. */
export const facilityCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/);
export const facilityName = z.string().trim().min(1).max(200);
export const facilityType = z.string().trim().min(1).max(100).nullable();

const onboardSchema = z.object({ code: facilityCode, name: facilityName, facilityType: facilityType.optional() }).strict();

@Injectable()
export class FacilityOnboardingService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-01 Onboard Healthcare Facility. Actor: WAH Central Administrator.
   *
   * Registers a facility (unique code, name, optional type) as Active. Onboarding enables no
   * module (UC-FMG-03) and appoints no Facility Administrator (admin scopes are ops-script only
   * until a use case owns them, C5). Updating the facility later is UC-FMG-02.
   */
  onboardHealthcareFacility(caller: UserCaller, input: unknown): Promise<{ facilityId: string; code: string }> {
    return runUseCase<{ facilityId: string; code: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-FMG-01',
        action: 'OnboardHealthcareFacility',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'facility', id: null },
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(onboardSchema, input);
        const after = await tx
          .insertInto('facilities')
          .values({ code: cmd.code, name: cmd.name, facility_type: cmd.facilityType ?? null, created_by: actor.userId, updated_by: actor.userId })
          .onConflict((oc) => oc.column('code').doNothing())
          .returning(['id', 'code', 'name', 'facility_type', 'status', 'created_at'])
          .executeTakeFirst();
        if (!after) throw conflict('FacilityCodeTaken');
        return {
          result: { facilityId: after.id, code: after.code },
          audit: { target: { type: 'facility', id: after.id }, facility_id: after.id, session_id: actor.sessionId, before: null, after },
        };
      },
    );
  }
}
