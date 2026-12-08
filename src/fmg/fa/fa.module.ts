import { FacilitiesController } from './facilities.controller';
import { FacilityDirectoryService } from './facility-directory.service';
import { Module } from '@nestjs/common';
import { FacilityInformationService } from './facility-information.service';
import { FacilityOnboardingService } from './facility-onboarding.service';

/**
 * Submodule 4.1 (FA): Facility Administration.
 * Use cases: UC-FMG-01, UC-FMG-02 (Figure VIIIi).
 */
@Module({
  controllers: [FacilitiesController],
  providers: [FacilityDirectoryService, FacilityOnboardingService, FacilityInformationService],
  exports: [FacilityDirectoryService, FacilityOnboardingService, FacilityInformationService],
})
export class FaModule {}
