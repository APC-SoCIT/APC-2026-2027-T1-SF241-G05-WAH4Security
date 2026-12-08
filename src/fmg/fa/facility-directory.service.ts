import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database, type Tx } from '../../common/database/database';
import { visibleFacilityIds } from '../../common/scope/group-facilities';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { notFound } from '../../common/use-case/errors';
import { parseInput, runUseCase, type UseCaseContext, uuid } from '../../common/use-case/run-use-case';
import { FACILITY_TYPES } from './facility-onboarding.service';

export const listFacilitiesSchema = z
  .object({
    status: z.enum(['Active', 'Inactive']).optional(),
    wahGroup: z.enum(['WAH4C', 'WAH4H']).optional(),
    facilityType: z.enum(FACILITY_TYPES).optional(),
    /** Part of the name, code or DOH code, case ignored. */
    search: z.string().trim().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).max(100_000).default(0),
  })
  .strict();
export const facilityIdSchema = z.object({ facilityId: uuid() }).strict();

/** One facility as the portal shows it (frontend Facility type). */
export interface FacilityView {
  id: string;
  code: string;
  name: string;
  facilityType: string | null;
  wahGroup: string | null;
  status: string;
  dohCode: string | null;
  philhealthAccreditation: string | null;
  address: {
    addressLine: string | null;
    barangay: string | null;
    cityMunicipality: string | null;
    province: string | null;
    region: string | null;
    postalCode: string | null;
    latitude: number | null;
    longitude: number | null;
  };
  contact: { email: string | null; phone: string | null; person: string | null };
  documents: { cipherkey: boolean; moa: boolean; moaAnnexes: boolean; nda: boolean };
  /** People with live access here, and Facility Administrators of this facility. */
  peopleCount: number;
  administratorCount: number;
}

export interface FacilityDetail extends FacilityView {
  modules: { moduleId: string; code: string; name: string; serviceCode: string; status: string; changedAt: Date }[];
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The Facilities page (supporting reads of UC-FMG-01 / UC-FMG-02, decision G4): list with filters
 * and paging, and one facility's detail with its modules. Super Admin: every facility. Facility
 * Admin: the facilities of their own WAH group (frontend lib/access.ts). Successful reads are not
 * audited; refusals are (as UC-FMG-02).
 */
@Injectable()
export class FacilityDirectoryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  listFacilities(caller: UserCaller, input: unknown = {}): Promise<{ total: number; limit: number; offset: number; facilities: FacilityView[] }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-FMG-02', action: 'ListFacilities', actor: { type: 'User', id: caller.userId }, client: caller.client },
      async (tx, ctx) => {
        const visible = await this.visible(tx, caller, ctx);
        const q = parseInput(listFacilitiesSchema, input);
        let base = tx.selectFrom('facilities as f');
        if (visible) base = base.where('f.id', 'in', visible);
        if (q.status) base = base.where('f.status', '=', q.status);
        if (q.wahGroup) base = base.where('f.wah_group', '=', q.wahGroup);
        if (q.facilityType) base = base.where('f.facility_type', '=', q.facilityType);
        if (q.search) {
          const like = `%${q.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          base = base.where((eb) => eb.or([eb('f.name', 'ilike', like), eb('f.code', 'ilike', like), eb('f.doh_code', 'ilike', like)]));
        }
        const { total } = await base.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow();
        const rows = await withCounts(base.selectAll('f')).orderBy('f.name').orderBy('f.id').limit(q.limit).offset(q.offset).execute();
        return { readOnly: { total, limit: q.limit, offset: q.offset, facilities: rows.map(toView) } };
      },
    );
  }

  getFacility(caller: UserCaller, input: unknown): Promise<FacilityDetail> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-FMG-02', action: 'GetFacility', actor: { type: 'User', id: caller.userId }, client: caller.client, target: { type: 'facility', id: null } },
      async (tx, ctx) => {
        const visible = await this.visible(tx, caller, ctx);
        const { facilityId } = parseInput(facilityIdSchema, input);
        ctx.setTarget({ type: 'facility', id: facilityId });
        // A facility outside the caller's group looks the same as a missing one.
        if (visible && !visible.includes(facilityId)) throw notFound('FacilityNotFound');
        const row = await withCounts(tx.selectFrom('facilities as f').selectAll('f').where('f.id', '=', facilityId)).executeTakeFirst();
        if (!row) throw notFound('FacilityNotFound');
        const modules = await tx
          .selectFrom('facility_modules as fm')
          .innerJoin('modules as m', 'm.id', 'fm.module_id')
          .innerJoin('participating_services as s', 's.id', 'm.service_id')
          .select(['fm.module_id as moduleId', 'm.code', 'm.name', 's.code as serviceCode', 'fm.status', 'fm.changed_at as changedAt'])
          .where('fm.facility_id', '=', facilityId)
          .orderBy('m.name')
          .execute();
        return { readOnly: { ...toView(row), modules, createdAt: row.created_at, updatedAt: row.updated_at } };
      },
    );
  }

  /** null = every facility (Super Admin); else the Facility Admin's group. */
  private async visible(tx: Tx, caller: UserCaller, ctx: UseCaseContext): Promise<string[] | null> {
    const actor = await loadActor(tx, caller);
    const kind = requireActor(actor, 'CentralAdministrator', 'FacilityAdministrator');
    ctx.setActor({ type: 'User', id: actor.userId }, actor.adminFacilityId);
    return kind === 'FacilityAdministrator' ? visibleFacilityIds(tx, actor.adminFacilityId!) : null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withCounts<Q extends { select: (...a: any[]) => any }>(q: Q) {
  return q.select([
    sql<number>`(SELECT count(*)::int FROM user_facilities uf WHERE uf.facility_id = f.id AND uf.status = 'Active')`.as('people_count'),
    sql<number>`(SELECT count(*)::int FROM administrative_assignments a WHERE a.facility_id = f.id AND a.revoked_at IS NULL)`.as('admin_count'),
  ]) as ReturnType<Q['select']>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toView(r: any): FacilityView {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    facilityType: r.facility_type,
    wahGroup: r.wah_group,
    status: r.status,
    dohCode: r.doh_code,
    philhealthAccreditation: r.philhealth_accreditation,
    address: {
      addressLine: r.address_line,
      barangay: r.barangay,
      cityMunicipality: r.city_municipality,
      province: r.province,
      region: r.region,
      postalCode: r.postal_code,
      latitude: r.latitude === null ? null : Number(r.latitude),
      longitude: r.longitude === null ? null : Number(r.longitude),
    },
    contact: { email: r.contact_email, phone: r.contact_phone, person: r.contact_person },
    documents: { cipherkey: r.cipherkey_on_file, moa: r.moa_on_file, moaAnnexes: r.moa_annexes_on_file, nda: r.nda_on_file },
    peopleCount: r.people_count,
    administratorCount: r.admin_count,
  };
}
