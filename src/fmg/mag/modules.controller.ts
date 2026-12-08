import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, ApiZodQuery, Doc, withPath } from '../../common/http/api-docs';
import { Caller } from '../../common/http/caller';
import type { UserCaller } from '../../common/use-case/caller';
import { listModulesSchema, ModuleCatalogService } from './module-catalog.service';
import { configureSchema, ModuleAvailabilityService } from './module-availability.service';
import { ModuleChangeRequestService, requestSchema } from './module-change-request.service';
import { ModuleChangeReviewService, reviewSchema } from './module-change-review.service';

/**
 * Submodule 4.2 (MAG): module availability per facility (UC-FMG-03), and module change requests
 * (UC-FMG-04) and their review (UC-FMG-05). A review never toggles a module (rule 2): carrying it
 * out is PUT /modules/{id}/availability with `sourceRequestId`.
 */
@ApiTags('Modules')
@Controller()
export class ModulesController {
  constructor(
    private readonly catalog: ModuleCatalogService,
    private readonly availability: ModuleAvailabilityService,
    private readonly requests: ModuleChangeRequestService,
    private readonly reviews: ModuleChangeReviewService,
  ) {}

  @Get('modules')
  @UseCase('UC-FMG-03', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-FMG-03', 'Modules with their status at a facility (and counts per status for a Super Admin)', 'Super Admin; Facility Admin (their facility)')
  @ApiZodQuery(listModulesSchema)
  list(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.catalog.listModules(caller, query);
  }

  @Put('modules/:moduleId/availability')
  @UseCase('UC-FMG-03', 'CentralAdministrator')
  @Doc('UC-FMG-03', 'Enable, disable or remove a module at one facility or at all facilities', 'Super Admin')
  @ApiZodBody(configureSchema, ['moduleId'])
  configure(@Caller() caller: UserCaller, @Param('moduleId') moduleId: string, @Body() body: unknown) {
    return this.availability.configureFacilityModuleAvailability(caller, withPath(body, { moduleId }));
  }

  @Post('requests/module-change')
  @UseCase('UC-FMG-04', 'FacilityAdministrator')
  @Doc('UC-FMG-04', 'Request a module change at the Facility Admin\'s facility', 'Facility Admin')
  @ApiZodBody(requestSchema)
  submit(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.requests.requestFacilityModuleChange(caller, body);
  }

  @Post('requests/module-change/:requestId/review')
  @UseCase('UC-FMG-05', 'CentralAdministrator')
  @Doc('UC-FMG-05', 'Approve, approve with changes, or reject a module change request', 'Super Admin')
  @ApiZodBody(reviewSchema, ['requestId'])
  @HttpCode(HttpStatus.OK)
  review(@Caller() caller: UserCaller, @Param('requestId') requestId: string, @Body() body: unknown) {
    return this.reviews.reviewFacilityModuleChangeRequest(caller, withPath(body, { requestId }));
  }

  @Post('requests/module-change/:requestId/cancel')
  @UseCase('UC-FMG-04', 'FacilityAdministrator')
  @Doc('UC-FMG-04', 'Cancel your own Pending module change request', 'Facility Admin')
  @HttpCode(HttpStatus.OK)
  cancel(@Caller() caller: UserCaller, @Param('requestId') requestId: string) {
    return this.requests.cancelFacilityModuleChangeRequest(caller, { requestId });
  }
}
