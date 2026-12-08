import { Body, Controller, Get, Headers, HttpCode, HttpStatus, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { RequestWithPrincipal } from '../common/auth/principal';
import { Public, UseCase } from '../common/auth/use-case.decorator';
import { ApiZodBody, ApiZodQuery, Doc, PublicDoc, queryInput, ServiceDoc, withPath } from '../common/http/api-docs';
import { Caller, Client, clientOf } from '../common/http/caller';
import { RateLimit } from '../common/http/rate-limit';
import type { UserCaller } from '../common/use-case/caller';
import { AccountStatusService, changeSchema } from './account-status.service';
import { activateSchema, ActivationService, openSchema } from './activation.service';
import { profileSchema, ProfileService } from './profile.service';
import { createSchema, UserAccountService } from './user-account.service';
import { listSchema, UserDirectoryService } from './user-directory.service';

type ClientInfo = { ip: string | null; userAgent: string | null };

/** Module 1 (IAL): user accounts (UC-IAL-01, UC-IAL-02) and the Users page. */
@ApiTags('Users')
@Controller('users')
export class UserAccountsController {
  constructor(
    private readonly directory: UserDirectoryService,
    private readonly accounts: UserAccountService,
    private readonly status: AccountStatusService,
    private readonly activation: ActivationService,
  ) {}

  @Get()
  @UseCase('UC-IAL-02', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-IAL-02', 'List users, with filters and paging', 'Super Admin; Facility Admin (their WAH group)')
  @ApiZodQuery(listSchema)
  list(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.directory.listUsers(caller, queryInput(query, { numbers: ['limit', 'offset'] }));
  }

  @Post('accounts')
  @UseCase('UC-IAL-01', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-IAL-01', 'Create a user account (no role; also fulfils an approved onboarding request)', 'Super Admin; Facility Admin at their facility')
  @ApiZodBody(createSchema)
  create(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.accounts.createUserAccount(caller, body);
  }

  @Patch(':userId/status')
  @UseCase('UC-IAL-02', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-IAL-02', 'Change account status (Active / Inactive / Deactivated), with a reason', 'Super Admin; Facility Admin for people at their facility')
  @ApiZodBody(changeSchema, ['userId'])
  setStatus(@Caller() caller: UserCaller, @Param('userId') userId: string, @Body() body: unknown) {
    return this.status.changeUserAccountStatus(caller, withPath(body, { userId }));
  }

  @Post(':userId/activation-link')
  @UseCase('UC-IAL-01', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-IAL-01', 'Resend the activation link to a Pending Activation account', 'Super Admin; Facility Admin for people at their facility')
  @HttpCode(HttpStatus.OK)
  resendActivation(@Caller() caller: UserCaller, @Param('userId') userId: string) {
    return this.activation.resendActivationLink(caller, { userId });
  }
}

/**
 * Account activation (part of UC-IAL-01): the new user opens the emailed link and sets their first
 * password. Public and rate limited. The token travels in the JSON body, never in the URL path.
 */
@ApiTags('Account activation')
@Controller('activation')
export class ActivationController {
  constructor(private readonly activation: ActivationService) {}

  @Post('open')
  @Public('UC-IAL-01')
  @RateLimit(20, 300)
  @PublicDoc('UC-IAL-01', 'Check an activation link: returns the email it is for and when it expires')
  @ApiZodBody(openSchema)
  @HttpCode(HttpStatus.OK)
  open(@Body() body: unknown, @Client() client: ClientInfo) {
    return this.activation.openActivationLink(body, client);
  }

  @Post()
  @Public('UC-IAL-01')
  @RateLimit(10, 300)
  @PublicDoc('UC-IAL-01', 'Activate the account: set the first password')
  @ApiZodBody(activateSchema)
  @HttpCode(HttpStatus.OK)
  activate(@Body() body: unknown, @Client() client: ClientInfo) {
    return this.activation.activateAccount(body, client);
  }
}

/**
 * UC-IAL-03 Update Own Profile, called by WAH4C / WAH4H / WAH4PCE on behalf of their signed-in user:
 * service client credentials in `Authorization: Basic`, the user's session token in `X-User-Session`.
 */
@ApiTags('Participating services')
@Controller('profile')
export class OwnProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Patch()
  @UseCase('UC-IAL-03', 'ParticipatingService')
  @ServiceDoc('UC-IAL-03', 'Update the signed-in user\'s own profile fields')
  @ApiHeader({ name: 'X-User-Session', required: true, description: 'The user\'s session token from sign-in' })
  @ApiZodBody(profileSchema)
  update(@Req() req: RequestWithPrincipal & Request, @Headers('x-user-session') userSession: string | undefined, @Body() body: unknown) {
    // The guard has already refused a request without well-formed client credentials.
    return this.profiles.updateOwnProfileViaService(req.serviceCredentials!, typeof userSession === 'string' ? userSession : '', body, clientOf(req));
  }
}
