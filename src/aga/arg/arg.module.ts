import { Module } from '@nestjs/common';
import { AccessChangeRequestService } from './access-change-request.service';
import { OnboardingRequestService } from './onboarding-request.service';
import { OnboardingReviewService } from './onboarding-review.service';

/**
 * Submodule 3.2 (ARG): Access Request Governance.
 * Use cases: UC-AGA-03, UC-AGA-04, UC-AGA-05, UC-AGA-06 (Figure VIIIg). Service layer only.
 */
@Module({
  providers: [OnboardingRequestService, OnboardingReviewService, AccessChangeRequestService],
  exports: [OnboardingRequestService, OnboardingReviewService, AccessChangeRequestService],
})
export class ArgModule {}
