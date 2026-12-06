import { Module } from '@nestjs/common';
import { ModuleAvailabilityService } from './module-availability.service';

/**
 * Submodule 4.2 (MAG): Module Availability Governance.
 * Use cases: UC-FMG-03, UC-FMG-04, UC-FMG-05 (Figure VIIIj). Built (service layer only): UC-FMG-03.
 */
@Module({
  providers: [ModuleAvailabilityService],
  exports: [ModuleAvailabilityService],
})
export class MagModule {}
