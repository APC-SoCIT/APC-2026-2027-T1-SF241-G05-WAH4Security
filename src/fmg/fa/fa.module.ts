import { Module } from '@nestjs/common';
import { FacilityInformationService } from './facility-information.service';
import { FacilityOnboardingService } from './facility-onboarding.service';

/**
 * Submodule 4.1 (FA): Facility Administration.
 * Use cases: UC-FMG-01, UC-FMG-02 (Figure VIIIi). Service layer only (no endpoints).
 */
@Module({
  providers: [FacilityOnboardingService, FacilityInformationService],
  exports: [FacilityOnboardingService, FacilityInformationService],
})
export class FaModule {}
