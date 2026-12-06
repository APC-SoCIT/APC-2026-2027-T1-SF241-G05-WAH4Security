import { Module } from '@nestjs/common';
import { OnboardingRequestService } from './onboarding-request.service';
import { OnboardingReviewService } from './onboarding-review.service';

/**
 * Submodule 3.2 (ARG): Access Request Governance.
 * Use cases: UC-AGA-03, UC-AGA-04, UC-AGA-05, UC-AGA-06 (Figure VIIIg).
 * Built (service layer only): UC-AGA-03, UC-AGA-04.
 */
@Module({
  providers: [OnboardingRequestService, OnboardingReviewService],
  exports: [OnboardingRequestService, OnboardingReviewService],
})
export class ArgModule {}
