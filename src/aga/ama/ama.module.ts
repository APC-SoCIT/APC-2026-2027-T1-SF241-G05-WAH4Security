import { Module } from '@nestjs/common';
import { AccessAssignmentService } from './access-assignment.service';
import { AccessModelService } from './access-model.service';
import { IalModule } from '../../ial/ial.module';
import { FacilityUserOnboardingService } from './facility-user-onboarding.service';

/**
 * Submodule 3.1 (AMA): Access Model & Assignment.
 * Use cases: UC-AGA-01, UC-AGA-02 (Figure VIIIf), and UC-AGA-08 / UC-AGA-09 onboarding as the
 * frontend implements them (UCDFD v10.7, not yet in docs/ucd). Service layer only (no endpoints).
 */
@Module({
  imports: [IalModule],
  providers: [AccessModelService, AccessAssignmentService, FacilityUserOnboardingService],
  exports: [AccessModelService, AccessAssignmentService, FacilityUserOnboardingService],
})
export class AmaModule {}
