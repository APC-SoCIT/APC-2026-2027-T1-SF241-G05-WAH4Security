import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { RequestWithPrincipal } from '../../common/auth/principal';
import { UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, Doc, ServiceDoc } from '../../common/http/api-docs';
import { Caller } from '../../common/http/caller';
import type { UserCaller } from '../../common/use-case/caller';
import { AuthorizationService, contextSchema } from './authorization.service';
import { ServiceDirectoryService } from './service-directory.service';

/**
 * Submodule 3.3 (RTA). UC-AGA-07 Authorize Service Access: WAH4C / WAH4H / WAH4PCE send their client
 * credentials (HTTP Basic) and the user's session token, facility and permission, and get back
 * only `{ decision, decisionId }`. Anything missing or failing is Denied (rule 1). Bad client
 * credentials are a 401 (audited).
 */
@ApiTags('Participating services')
@Controller()
export class AuthorizationController {
  constructor(
    private readonly authorization: AuthorizationService,
    private readonly services: ServiceDirectoryService,
  ) {}

  @Post('authorize')
  @UseCase('UC-AGA-07', 'ParticipatingService')
  @ServiceDoc('UC-AGA-07', 'May this user do this, at this facility? Returns Authorized or Denied')
  @ApiZodBody(contextSchema)
  @HttpCode(HttpStatus.OK)
  authorize(@Req() req: RequestWithPrincipal, @Body() body: unknown) {
    // The guard has already refused a request without well-formed client credentials.
    return this.authorization.authorizeServiceAccess(req.serviceCredentials!, body);
  }

  @Get('services')
  @UseCase('UC-AGA-07', 'CentralAdministrator')
  @Doc('UC-AGA-07', 'Participating services, their module counts and usable credential counts (no ids or secrets)', 'Super Admin')
  list(@Caller() caller: UserCaller) {
    return this.services.listParticipatingServices(caller);
  }
}
