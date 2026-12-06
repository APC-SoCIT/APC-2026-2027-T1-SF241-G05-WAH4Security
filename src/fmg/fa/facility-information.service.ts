import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, invalid, notFound } from '../../common/use-case/errors';
import { parseInput, rawId, runUseCase, uuid } from '../../common/use-case/run-use-case';
import { addressColumns, FACILITY_COLUMNS, facilityAddress, facilityName, facilityType } from './facility-onboarding.service';

const updateSchema = z
  .object({
    facilityId: uuid(),
    name: facilityName.optional(),
    facilityType: facilityType.optional(),
    /** Only the address fields given change; null clears one. */
    address: facilityAddress.optional(),
    /**
     * Facility lifecycle (never deleted). An Inactive facility's Facility Administrator scope stops
     * working and UC-AGA-07 denies everything there (SRS REQ-04.1: UC-FMG-02 updates "facility
     * profiles or operational status").
     */
    status: z.enum(['Active', 'Inactive']).optional(),
  })
  .strict();

const COLUMNS = [...FACILITY_COLUMNS, 'updated_at', 'updated_by'] as const;

@Injectable()
export class FacilityInformationService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-02 Update Facility Information. Actor: WAH Central Administrator.
   * Changes a facility's name, type, address hierarchy or status (Active / Inactive). The code is
   * immutable.
   * Before/after audited.
   */
  updateFacilityInformation(caller: UserCaller, input: unknown): Promise<{ facilityId: string }> {
    return runUseCase<{ facilityId: string }>(
      { db: this.db, audit: this.audit },
      {
        useCase: 'UC-FMG-02',
        action: 'UpdateFacilityInformation',
        actor: { type: 'User', id: caller.userId },
        client: caller.client,
        target: { type: 'facility', id: rawId(input, 'facilityId') },
        facilityId: rawId(input, 'facilityId'),
      },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const cmd = parseInput(updateSchema, input);
        const changes = {
          ...(cmd.name !== undefined ? { name: cmd.name } : {}),
          ...(cmd.facilityType !== undefined ? { facility_type: cmd.facilityType } : {}),
          ...(cmd.status !== undefined ? { status: cmd.status } : {}),
          ...addressColumns(cmd.address),
        };
        if (!Object.keys(changes).length) throw invalid('NothingToChange');

        const before = await tx.selectFrom('facilities').select(COLUMNS).where('id', '=', cmd.facilityId).forUpdate().executeTakeFirst();
        if (!before) throw notFound('FacilityNotFound');
        const same = (a: unknown, b: unknown) => (a === null || b === null ? a === b : String(a) === String(b) || Number(a) === Number(b));
        const unchanged = Object.entries(changes).every(([k, v]) => same(before[k as keyof typeof before], v));
        if (unchanged) throw conflict('NothingChanged');

        const after = await tx
          .updateTable('facilities')
          .set({ ...changes, updated_by: actor.userId, updated_at: sql`now()` })
          .where('id', '=', cmd.facilityId)
          .returning(COLUMNS)
          .executeTakeFirstOrThrow();
        return {
          result: { facilityId: after.id },
          audit: { target: { type: 'facility', id: after.id }, facility_id: after.id, session_id: actor.sessionId, before, after },
        };
      },
    );
  }
}
