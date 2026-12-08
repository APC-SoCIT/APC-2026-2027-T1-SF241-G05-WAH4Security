import { RequestsController } from './requests.controller';
import { Module } from '@nestjs/common';
import { AccessChangeRequestService } from './access-change-request.service';
import { AccessChangeReviewService } from './access-change-review.service';
import { OnboardingRequestService } from './onboarding-request.service';
import { OnboardingReviewService } from './onboarding-review.service';
import { RequestQueueService } from './request-queue.service';

/**
 * Submodule 3.2 (ARG): Access Request Governance.
 * Use cases: UC-AGA-03, UC-AGA-04, UC-AGA-05, UC-AGA-06 (Figure VIIIg).
 */
@Module({
  controllers: [RequestsController],
  providers: [OnboardingRequestService, OnboardingReviewService, AccessChangeRequestService, AccessChangeReviewService, RequestQueueService],
  exports: [OnboardingRequestService, OnboardingReviewService, AccessChangeRequestService, AccessChangeReviewService, RequestQueueService],
})
export class ArgModule {}
