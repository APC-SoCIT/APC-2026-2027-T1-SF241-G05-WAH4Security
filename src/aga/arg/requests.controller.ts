import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, ApiZodQuery, Doc, queryInput, withPath } from '../../common/http/api-docs';
import { Caller } from '../../common/http/caller';
import type { UserCaller } from '../../common/use-case/caller';
import { AccessChangeRequestService, requestSchema as accessChangeSchema } from './access-change-request.service';
import { AccessChangeReviewService, reviewSchema as accessChangeReviewSchema } from './access-change-review.service';
import { OnboardingRequestService, submitSchema as onboardingSchema } from './onboarding-request.service';
import { OnboardingReviewService, reviewSchema as onboardingReviewSchema } from './onboarding-review.service';
import { listSchema, RequestQueueService } from './request-queue.service';

/**
 * Submodule 3.2 (ARG): Facility Admins submit and cancel onboarding (UC-AGA-03) and access-change
 * (UC-AGA-05) requests; Super Admins review them (UC-AGA-04, UC-AGA-06). A review only changes the
 * request's status (rule 2): carrying it out is a separate call to POST /users/accounts,
 * POST /users or PATCH /users/{id}/access with `sourceRequestId`.
 */
@ApiTags('Requests')
@Controller('requests')
export class RequestsController {
  constructor(
    private readonly queue: RequestQueueService,
    private readonly onboarding: OnboardingRequestService,
    private readonly onboardingReview: OnboardingReviewService,
    private readonly accessChange: AccessChangeRequestService,
    private readonly accessChangeReview: AccessChangeReviewService,
  ) {}

  @Get()
  @UseCase('UC-AGA-04', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-AGA-04 / 06 / FMG-05', 'Request queue: onboarding, access-change and module-change requests, with filters and paging', 'Super Admin (all); Facility Admin (their facility\'s)')
  @ApiZodQuery(listSchema)
  list(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.queue.listGovernanceRequests(caller, queryInput(query, { numbers: ['limit', 'offset'], booleans: ['awaitingFulfilment'] }));
  }

  @Post('onboarding')
  @UseCase('UC-AGA-03', 'FacilityAdministrator')
  @Doc('UC-AGA-03', 'Request onboarding of a person at the Facility Admin\'s facility', 'Facility Admin')
  @ApiZodBody(onboardingSchema)
  submitOnboarding(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.onboarding.requestFacilityUserOnboarding(caller, body);
  }

  @Post('onboarding/:requestId/review')
  @UseCase('UC-AGA-04', 'CentralAdministrator')
  @Doc('UC-AGA-04', 'Approve, approve with changes, or reject an onboarding request', 'Super Admin')
  @ApiZodBody(onboardingReviewSchema, ['requestId'])
  @HttpCode(HttpStatus.OK)
  reviewOnboarding(@Caller() caller: UserCaller, @Param('requestId') requestId: string, @Body() body: unknown) {
    return this.onboardingReview.reviewFacilityUserOnboardingRequest(caller, withPath(body, { requestId }));
  }

  @Post('onboarding/:requestId/cancel')
  @UseCase('UC-AGA-03', 'FacilityAdministrator')
  @Doc('UC-AGA-03', 'Cancel your own Pending onboarding request', 'Facility Admin')
  @HttpCode(HttpStatus.OK)
  cancelOnboarding(@Caller() caller: UserCaller, @Param('requestId') requestId: string) {
    return this.onboarding.cancelFacilityUserOnboardingRequest(caller, { requestId });
  }

  @Post('access-change')
  @UseCase('UC-AGA-05', 'FacilityAdministrator')
  @Doc('UC-AGA-05', 'Request an access change for a person at the Facility Admin\'s facility', 'Facility Admin')
  @ApiZodBody(accessChangeSchema)
  submitAccessChange(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.accessChange.requestFacilityUserAccessChange(caller, body);
  }

  @Post('access-change/:requestId/review')
  @UseCase('UC-AGA-06', 'CentralAdministrator')
  @Doc('UC-AGA-06', 'Approve, approve with changes, or reject an access-change request', 'Super Admin')
  @ApiZodBody(accessChangeReviewSchema, ['requestId'])
  @HttpCode(HttpStatus.OK)
  reviewAccessChange(@Caller() caller: UserCaller, @Param('requestId') requestId: string, @Body() body: unknown) {
    return this.accessChangeReview.reviewFacilityUserAccessChangeRequest(caller, withPath(body, { requestId }));
  }

  @Post('access-change/:requestId/cancel')
  @UseCase('UC-AGA-05', 'FacilityAdministrator')
  @Doc('UC-AGA-05', 'Cancel your own Pending access-change request', 'Facility Admin')
  @HttpCode(HttpStatus.OK)
  cancelAccessChange(@Caller() caller: UserCaller, @Param('requestId') requestId: string) {
    return this.accessChange.cancelFacilityUserAccessChangeRequest(caller, { requestId });
  }
}
