import { ModulesController } from './modules.controller';
import { ModuleCatalogService } from './module-catalog.service';
import { Module } from '@nestjs/common';
import { ModuleAvailabilityService } from './module-availability.service';
import { ModuleChangeRequestService } from './module-change-request.service';
import { ModuleChangeReviewService } from './module-change-review.service';

/**
 * Submodule 4.2 (MAG): Module Availability Governance.
 * Use cases: UC-FMG-03, UC-FMG-04, UC-FMG-05 (Figure VIIIj).
 */
@Module({
  controllers: [ModulesController],
  providers: [ModuleCatalogService, ModuleAvailabilityService, ModuleChangeRequestService, ModuleChangeReviewService],
  exports: [ModuleCatalogService, ModuleAvailabilityService, ModuleChangeRequestService, ModuleChangeReviewService],
})
export class MagModule {}
