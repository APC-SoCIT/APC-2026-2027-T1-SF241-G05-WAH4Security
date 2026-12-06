import { Module } from '@nestjs/common';
import { AuthorizationService } from './authorization.service';

/**
 * Submodule 3.3 (RTA): Runtime Authorization.
 * Use case: UC-AGA-07 (Figure VIIIh). Service layer only: `POST /authorize` belongs to the API layer.
 */
@Module({ providers: [AuthorizationService], exports: [AuthorizationService] })
export class RtaModule {}
