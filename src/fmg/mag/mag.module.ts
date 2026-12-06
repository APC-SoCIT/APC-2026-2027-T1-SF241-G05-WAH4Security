import { Module } from '@nestjs/common';
import { ModuleAvailabilityService } from './module-availability.service';
import { ModuleChangeRequestService } from './module-change-request.service';
import { ModuleChangeReviewService } from './module-change-review.service';

/**
 * Submodule 4.2 (MAG): Module Availability Governance.
 * Use cases: UC-FMG-03, UC-FMG-04, UC-FMG-05 (Figure VIIIj). Service layer only (no endpoints).
 */
@Module({
  providers: [ModuleAvailabilityService, ModuleChangeRequestService, ModuleChangeReviewService],
  exports: [ModuleAvailabilityService, ModuleChangeRequestService, ModuleChangeReviewService],
})
export class MagModule {}
