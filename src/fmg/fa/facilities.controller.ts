import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, ApiZodQuery, Doc, withPath } from '../../common/http/api-docs';
import { Caller } from '../../common/http/caller';
import type { UserCaller } from '../../common/use-case/caller';
import { FacilityDirectoryService, listFacilitiesSchema } from './facility-directory.service';
import { FacilityInformationService, updateSchema } from './facility-information.service';
import { FacilityOnboardingService, onboardSchema } from './facility-onboarding.service';

/** Submodule 4.1 (FA): onboarding (UC-FMG-01) and maintaining (UC-FMG-02) facilities. */
@ApiTags('Facilities')
@Controller('facilities')
export class FacilitiesController {
  constructor(
    private readonly directory: FacilityDirectoryService,
    private readonly onboarding: FacilityOnboardingService,
    private readonly information: FacilityInformationService,
  ) {}

  @Get()
  @UseCase('UC-FMG-02', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-FMG-02', 'List facilities, with filters and paging', 'Super Admin (all); Facility Admin (their WAH group)')
  @ApiZodQuery(listFacilitiesSchema)
  list(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.directory.listFacilities(caller, query);
  }

  @Get(':facilityId')
  @UseCase('UC-FMG-02', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-FMG-02', 'One facility with its modules and counts', 'Super Admin; Facility Admin (their WAH group)')
  get(@Caller() caller: UserCaller, @Param('facilityId') facilityId: string) {
    return this.directory.getFacility(caller, { facilityId });
  }

  @Post()
  @UseCase('UC-FMG-01', 'CentralAdministrator')
  @Doc('UC-FMG-01', 'Onboard a healthcare facility (its type\'s modules start Enabled)', 'Super Admin')
  @ApiZodBody(onboardSchema)
  create(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.onboarding.onboardHealthcareFacility(caller, body);
  }

  @Patch(':facilityId')
  @UseCase('UC-FMG-02', 'CentralAdministrator')
  @Doc('UC-FMG-02', 'Update facility information or status (Active / Inactive)', 'Super Admin')
  @ApiZodBody(updateSchema, ['facilityId'])
  update(@Caller() caller: UserCaller, @Param('facilityId') facilityId: string, @Body() body: unknown) {
    return this.information.updateFacilityInformation(caller, withPath(body, { facilityId }));
  }
}
