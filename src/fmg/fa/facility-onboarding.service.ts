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

/**
 * Address hierarchy (SRS: "address hierarchy"; migration 9). All optional; null clears a field on
 * update. TODO(facility-address): interim field set until the lead developers confirm it.
 */
const addressText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
export const facilityAddress = z
  .object({
    addressLine: addressText(300),
    barangay: addressText(120),
    cityMunicipality: addressText(120),
    province: addressText(120),
    region: addressText(60),
    postalCode: z.string().trim().regex(/^[0-9]{4}$/).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
  })
  .strict()
  .refine((a) => (a.latitude === undefined) === (a.longitude === undefined) && (a.latitude === null) === (a.longitude === null), {
    message: 'LatitudeAndLongitudeTogether',
    path: ['latitude'],
  });
export type FacilityAddress = z.infer<typeof facilityAddress>;

type AddressText = 'address_line' | 'barangay' | 'city_municipality' | 'province' | 'region' | 'postal_code';
type AddressColumns = Partial<Record<AddressText, string | null> & Record<'latitude' | 'longitude', number | null>>;

/** Maps the address input to facilities columns, keeping only the fields given. */
export function addressColumns(a: FacilityAddress | undefined): AddressColumns {
  if (!a) return {};
  const out: AddressColumns = {};
  const put = <K extends keyof AddressColumns>(k: K, v: AddressColumns[K] | undefined) => {
    if (v !== undefined) out[k] = v;
  };
  put('address_line', a.addressLine);
  put('barangay', a.barangay);
  put('city_municipality', a.cityMunicipality);
  put('province', a.province);
  put('region', a.region);
  put('postal_code', a.postalCode);
  put('latitude', a.latitude);
  put('longitude', a.longitude);
  return out;
}

export const FACILITY_COLUMNS = [
  'id',
  'code',
  'name',
  'facility_type',
  'status',
  'address_line',
  'barangay',
  'city_municipality',
  'province',
  'region',
  'postal_code',
  'latitude',
  'longitude',
] as const;

const onboardSchema = z
  .object({ code: facilityCode, name: facilityName, facilityType: facilityType.optional(), address: facilityAddress.optional() })
  .strict();

@Injectable()
export class FacilityOnboardingService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * UC-FMG-01 Onboard Healthcare Facility. Actor: WAH Central Administrator.
   *
   * Registers a facility (unique code, name, optional type and address hierarchy) as Active. Onboarding enables no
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
          .values({ code: cmd.code, name: cmd.name, facility_type: cmd.facilityType ?? null, ...addressColumns(cmd.address), created_by: actor.userId, updated_by: actor.userId })
          .onConflict((oc) => oc.column('code').doNothing())
          .returning([...FACILITY_COLUMNS, 'created_at'])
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
