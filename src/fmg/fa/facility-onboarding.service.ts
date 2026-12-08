import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { sql } from 'kysely';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { conflict, invalid } from '../../common/use-case/errors';
import { parseInput, runUseCase } from '../../common/use-case/run-use-case';

/** Facility codes: upper-case letters, digits and dashes (e.g. `QC-HC-001`). Immutable once created. */
export const facilityCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{1,31}$/);
export const facilityName = z.string().trim().min(1).max(200);
/** The client's facility types (questionnaire Section 13) plus the client head office; a fixed list (migration 11). */
export const FACILITY_TYPES = [
  'Rural Health Unit',
  'Private YAKAP facility',
  'OPD Hospital with YAKAP',
  'Private facility with MCP',
  'Private facility with ABTC',
  'Client head office',
] as const;
export const facilityType = z.enum(FACILITY_TYPES).nullable();
const YAKAP_TYPES: readonly string[] = ['Private YAKAP facility', 'OPD Hospital with YAKAP'];

/** The WAH group (system) a facility belongs to: WAH4Clinic or WAH4Hospital. */
export const wahGroup = z.enum(['WAH4C', 'WAH4H']);

const optText = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
/** The rest of the client's onboarding form. Only the documents' on-file status is kept, never a Cipherkey value. */
export const facilityProfile = {
  dohCode: z.string().trim().min(1).max(40).nullable().optional(),
  wahGroup: wahGroup.nullable().optional(),
  philhealthAccreditation: optText(60),
  contactEmail: z.string().trim().toLowerCase().max(254).email().nullable().optional(),
  contactPhone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/).nullable().optional(),
  contactPerson: optText(200),
  documents: z
    .object({ cipherkey: z.boolean().optional(), moa: z.boolean().optional(), moaAnnexes: z.boolean().optional(), nda: z.boolean().optional() })
    .strict()
    .optional(),
};
type ProfileInput = { [K in keyof typeof facilityProfile]?: z.infer<(typeof facilityProfile)[K]> };

/** Maps the profile input to facilities columns, keeping only the fields given. */
export function profileColumns(p: ProfileInput) {
  const out: Record<string, unknown> = {};
  if (p.dohCode !== undefined) out.doh_code = p.dohCode;
  if (p.wahGroup !== undefined) out.wah_group = p.wahGroup;
  if (p.philhealthAccreditation !== undefined) out.philhealth_accreditation = p.philhealthAccreditation;
  if (p.contactEmail !== undefined) out.contact_email = p.contactEmail;
  if (p.contactPhone !== undefined) out.contact_phone = p.contactPhone;
  if (p.contactPerson !== undefined) out.contact_person = p.contactPerson;
  const d = p.documents ?? {};
  if (d.cipherkey !== undefined) out.cipherkey_on_file = d.cipherkey;
  if (d.moa !== undefined) out.moa_on_file = d.moa;
  if (d.moaAnnexes !== undefined) out.moa_annexes_on_file = d.moaAnnexes;
  if (d.nda !== undefined) out.nda_on_file = d.nda;
  return out as Partial<Record<
    'doh_code' | 'wah_group' | 'philhealth_accreditation' | 'contact_email' | 'contact_phone' | 'contact_person', string | null
  > & Record<'cipherkey_on_file' | 'moa_on_file' | 'moa_annexes_on_file' | 'nda_on_file', boolean>>;
}

/** A YAKAP facility needs its PhilHealth accreditation (frontend FacilityFormDialog). */
export function needsPhilhealth(type: string | null | undefined, accreditation: string | null | undefined): boolean {
  return !!type && YAKAP_TYPES.includes(type) && !accreditation;
}

/** DOH codes are unique, compared without case or spaces as the frontend does. */
export async function dohCodeTaken(tx: Tx, dohCode: string, exceptFacilityId?: string): Promise<boolean> {
  let q = tx.selectFrom('facilities').select('id').where(sql`lower(replace(doh_code, ' ', ''))`, '=', dohCode.replace(/\s/g, '').toLowerCase());
  if (exceptFacilityId) q = q.where('id', '<>', exceptFacilityId);
  return !!(await q.executeTakeFirst());
}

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
  'doh_code',
  'wah_group',
  'philhealth_accreditation',
  'contact_email',
  'contact_phone',
  'contact_person',
  'cipherkey_on_file',
  'moa_on_file',
  'moa_annexes_on_file',
  'nda_on_file',
] as const;

export const onboardSchema = z
  .object({
    code: facilityCode,
    name: facilityName,
    facilityType: facilityType.optional(),
    address: facilityAddress.optional(),
    ...facilityProfile,
    /** Required at onboarding (frontend): the DOH facility code and the system (WAH group). */
    dohCode: z.string().trim().min(1).max(40),
    wahGroup,
  })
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
   * Registers a facility as Active: unique code, name, type (fixed list), address hierarchy, and the
   * client's onboarding form fields: DOH facility code (required, unique), system / WAH group
   * (required), PhilHealth accreditation (required for YAKAP types), contact email / phone / person,
   * and which documents are on file (Cipherkey, MOA, MOA annexes, NDA; never the Cipherkey itself).
   * Starting modules (frontend: each facility type has its modules): the active modules listed for
   * the facility's type in `facility_type_modules` (seed / ops managed) are Enabled in the same
   * transaction; none when the type has no list or no type is given. Every later availability change
   * is UC-FMG-03. Onboarding appoints no Facility Administrator (admin scopes are ops-script only
   * until a use case owns them, C5). Updating the facility later is UC-FMG-02.
   */
  onboardHealthcareFacility(caller: UserCaller, input: unknown): Promise<{ facilityId: string; code: string; enabledModuleIds: string[] }> {
    return runUseCase<{ facilityId: string; code: string; enabledModuleIds: string[] }>(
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
        if (needsPhilhealth(cmd.facilityType, cmd.philhealthAccreditation)) throw invalid('PhilhealthAccreditationRequired', ['philhealthAccreditation']);
        if (await dohCodeTaken(tx, cmd.dohCode)) throw conflict('DohCodeTaken');
        const after = await tx
          .insertInto('facilities')
          .values({
            code: cmd.code,
            name: cmd.name,
            facility_type: cmd.facilityType ?? null,
            ...addressColumns(cmd.address),
            ...profileColumns(cmd),
            created_by: actor.userId,
            updated_by: actor.userId,
          })
          .onConflict((oc) => oc.column('code').doNothing())
          .returning([...FACILITY_COLUMNS, 'created_at'])
          .executeTakeFirst();
        if (!after) throw conflict('FacilityCodeTaken');

        // The facility type's starting modules (frontend: a new facility gets its type's modules).
        const modules = after.facility_type
          ? await tx
              .selectFrom('facility_type_modules as t')
              .innerJoin('modules as m', 'm.id', 't.module_id')
              .select('m.id')
              .where('t.facility_type', '=', after.facility_type)
              .where('m.active', '=', true)
              .orderBy('m.code')
              .execute()
          : [];
        if (modules.length) {
          await tx
            .insertInto('facility_modules')
            .values(modules.map((m) => ({ facility_id: after.id, module_id: m.id, status: 'Enabled' as const, changed_by: actor.userId })))
            .execute();
        }
        return {
          result: { facilityId: after.id, code: after.code, enabledModuleIds: modules.map((m) => m.id) },
          audit: {
            target: { type: 'facility', id: after.id },
            facility_id: after.id,
            session_id: actor.sessionId,
            before: null,
            after: { ...after, enabled_module_ids: modules.map((m) => m.id) },
          },
        };
      },
    );
  }
}
