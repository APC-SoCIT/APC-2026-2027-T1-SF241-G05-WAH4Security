import { Module } from '@nestjs/common';
import { FacilityOnboardingService } from './facility-onboarding.service';

/**
 * Submodule 4.1 (FA): Facility Administration.
 * Use cases: UC-FMG-01, UC-FMG-02 (Figure VIIIi). Built (service layer only): UC-FMG-01.
 */
@Module({
  providers: [FacilityOnboardingService],
  exports: [FacilityOnboardingService],
})
export class FaModule {}
