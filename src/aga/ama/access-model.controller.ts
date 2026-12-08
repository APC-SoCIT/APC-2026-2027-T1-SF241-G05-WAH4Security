import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, ApiZodQuery, Doc, queryInput, withPath } from '../../common/http/api-docs';
import { Caller } from '../../common/http/caller';
import type { UserCaller } from '../../common/use-case/caller';
import { AccessAssignmentService, assignSchema } from './access-assignment.service';
import { AccessModelDirectoryService, listRolesSchema } from './access-model-directory.service';
import { AccessModelService, commandSchema } from './access-model.service';
import { batchSchema, FacilityUserOnboardingService, onboardOneSchema } from './facility-user-onboarding.service';

const BOTH = 'Super Admin; Facility Admin at their facility, allowlisted roles and permissions only';

/** Submodule 3.1 (AMA): onboarding people with a role (UC-AGA-08 / 09) and changing their access (UC-AGA-02). */
@ApiTags('Users')
@Controller('users')
export class UserAccessController {
  constructor(
    private readonly onboarding: FacilityUserOnboardingService,
    private readonly assignment: AccessAssignmentService,
  ) {}

  @Post()
  @UseCase('UC-AGA-09', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-AGA-09', 'Onboard one person at a facility with a role (creates the account or reuses an existing one)', BOTH)
  @ApiZodBody(onboardOneSchema)
  onboard(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.onboarding.onboardFacilityUser(caller, body);
  }

  @Post('batch')
  @UseCase('UC-AGA-08', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-AGA-08', 'Batch onboarding: check the rows (validateOnly) or onboard them all', BOTH)
  @ApiZodBody(batchSchema)
  @HttpCode(HttpStatus.OK)
  batch(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.onboarding.batchOnboardFacilityUsers(caller, body);
  }

  @Patch(':userId/access')
  @UseCase('UC-AGA-02', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-AGA-02', 'Change a person\'s roles and permission overrides at a facility (AddRole, RemoveRole, Grant/Revoke, …)', BOTH)
  @ApiZodBody(assignSchema, ['userId'])
  changeAccess(@Caller() caller: UserCaller, @Param('userId') userId: string, @Body() body: unknown) {
    return this.assignment.assignUserAccess(caller, withPath(body, { userId }));
  }
}

/** Submodule 3.1 (AMA): the role and permission catalog and the grantable allowlist (UC-AGA-01). */
@ApiTags('Roles and permissions')
@Controller()
export class AccessModelController {
  constructor(
    private readonly directory: AccessModelDirectoryService,
    private readonly model: AccessModelService,
  ) {}

  @Get('roles')
  @UseCase('UC-AGA-01', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-AGA-01', 'Roles (with permission ids and holder counts) and permissions; with facilityId, what that facility may grant', 'Super Admin; Facility Admin sees only their grantable list')
  @ApiZodQuery(listRolesSchema)
  list(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.directory.listRolesAndPermissions(caller, queryInput(query, { booleans: ['includeInactive'] }));
  }

  @Post('access-model/changes')
  @UseCase('UC-AGA-01', 'CentralAdministrator')
  @Doc('UC-AGA-01', 'Create or edit a role or permission, change a role\'s permissions, or edit a facility\'s grantable list (one command per call)', 'Super Admin only')
  @ApiZodBody(commandSchema)
  @HttpCode(HttpStatus.OK)
  change(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.model.configureRolesAndPermissions(caller, body);
  }
}
