import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'kysely';
import { AuditService } from '../../common/audit/audit.service';
import { DATABASE, type Database } from '../../common/database/database';
import { loadActor, requireActor, type UserCaller } from '../../common/use-case/caller';
import { runUseCase } from '../../common/use-case/run-use-case';

export interface ServiceView {
  id: string;
  code: string;
  name: string;
  active: boolean;
  moduleCount: number;
  /** Usable credentials (not revoked, not expired). Ids and secrets are never shown. */
  activeCredentialCount: number;
  /** UC-AGA-07 decisions are in the audit log (filter by use case UC-AGA-07). */
}

/**
 * The participating services WAH4C / WAH4H / WAH4PCE that call UC-AGA-07 (supporting read for the
 * portal; registering services and issuing credentials stay ops-only, C7). Super Admin only.
 */
@Injectable()
export class ServiceDirectoryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  listParticipatingServices(caller: UserCaller): Promise<{ services: ServiceView[] }> {
    return runUseCase(
      { db: this.db, audit: this.audit },
      { useCase: 'UC-AGA-07', action: 'ListParticipatingServices', actor: { type: 'User', id: caller.userId }, client: caller.client },
      async (tx) => {
        const actor = await loadActor(tx, caller);
        requireActor(actor, 'CentralAdministrator');
        const services = await tx
          .selectFrom('participating_services as s')
          .select(['s.id', 's.code', 's.name', 's.active'])
          .select([
            sql<number>`(SELECT count(*)::int FROM modules m WHERE m.service_id = s.id)`.as('moduleCount'),
            sql<number>`(SELECT count(*)::int FROM service_api_credentials c WHERE c.service_id = s.id AND c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at > now()))`.as('activeCredentialCount'),
          ])
          .orderBy('s.code')
          .execute();
        return { readOnly: { services } };
      },
    );
  }
}
