import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { UseCase } from '../common/auth/use-case.decorator';
import { ApiZodBody, ApiZodQuery, Doc, queryInput, withPath } from '../common/http/api-docs';
import { Caller } from '../common/http/caller';
import type { UserCaller } from '../common/use-case/caller';
import { listSchema, SessionAdministrationService, terminateSchema } from './session-administration.service';

/** UC-ASS-04 Terminate Active Session (module level of ASS). */
@ApiTags('Sign-in and sessions')
@Controller('sessions')
export class SessionAdministrationController {
  constructor(private readonly sessions: SessionAdministrationService) {}

  @Get()
  @UseCase('UC-ASS-04', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-ASS-04', 'List active sessions', 'Super Admin; Facility Admin for people in their WAH group')
  @ApiZodQuery(listSchema)
  list(@Caller() caller: UserCaller, @Query() query: Record<string, unknown>) {
    return this.sessions.listActiveSessions(caller, queryInput(query, { numbers: ['limit'] }));
  }

  @Post(':sessionId/terminate')
  @UseCase('UC-ASS-04', 'CentralAdministrator', 'FacilityAdministrator')
  @Doc('UC-ASS-04', 'End someone else\'s session', 'Super Admin; Facility Admin for people in their WAH group')
  @ApiZodBody(terminateSchema, ['sessionId'])
  @HttpCode(HttpStatus.OK)
  terminate(@Caller() caller: UserCaller, @Param('sessionId') sessionId: string, @Body() body: unknown) {
    return this.sessions.terminateActiveSession(caller, withPath(body, { sessionId }));
  }
}
