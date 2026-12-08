import { AccessModelController, UserAccessController } from './access-model.controller';
import { AccessModelDirectoryService } from './access-model-directory.service';
import { Module } from '@nestjs/common';
import { AccessAssignmentService } from './access-assignment.service';
import { AccessModelService } from './access-model.service';
import { IalModule } from '../../ial/ial.module';
import { FacilityUserOnboardingService } from './facility-user-onboarding.service';

/**
 * Submodule 3.1 (AMA): Access Model & Assignment.
 * Use cases: UC-AGA-01, UC-AGA-02 (Figure VIIIf), and UC-AGA-08 / UC-AGA-09 onboarding as the
 * frontend implements them (UCDFD v10.7, not yet in docs/ucd).
 */
@Module({
  imports: [IalModule],
  controllers: [UserAccessController, AccessModelController],
  providers: [AccessModelService, AccessAssignmentService, FacilityUserOnboardingService, AccessModelDirectoryService],
  exports: [AccessModelService, AccessAssignmentService, FacilityUserOnboardingService],
})
export class AmaModule {}
