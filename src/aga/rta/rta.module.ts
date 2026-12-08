import { Module } from '@nestjs/common';
import { AuthorizationController } from './authorization.controller';
import { AuthorizationService } from './authorization.service';
import { ServiceDirectoryService } from './service-directory.service';

/**
 * Submodule 3.3 (RTA): Runtime Authorization.
 * Use case: UC-AGA-07 (Figure VIIIh). `POST /api/v1/authorize`, plus the participating-services list for the portal.
 */
@Module({
  controllers: [AuthorizationController],
  providers: [AuthorizationService, ServiceDirectoryService],
  exports: [AuthorizationService, ServiceDirectoryService],
})
export class RtaModule {}
