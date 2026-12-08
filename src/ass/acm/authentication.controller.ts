import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Post, Put, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { parseBasic } from '../../common/auth/access.guard';
import { Public, UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, Doc, PublicDoc } from '../../common/http/api-docs';
import { Caller, Client, clientIp } from '../../common/http/caller';
import { RateLimit } from '../../common/http/rate-limit';
import type { UserCaller } from '../../common/use-case/caller';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH } from './authentication.policy';
import { AuthenticationService } from './authentication.service';
import { changeSchema, CredentialService } from './credential.service';
import { OwnSessionService } from './own-session.service';
import { completeSchema, RecoveryService, startSchema } from './recovery.service';

export { clientIp };

export const signInSchema = z.object({
  email: z.string().trim().min(3).max(MAX_EMAIL_LENGTH).email(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  /**
   * Participating app the session is for; omit for the administrative portal (administrators
   * only). An app session needs the app's service credentials as HTTP Basic; with them this may be
   * omitted, and when given it must be the credentials' own app.
   */
  service: z
    .string()
    .regex(/^[A-Z0-9]{2,32}$/)
    .optional(),
});

/**
 * Submodule 2.1 (ACM): sign-in, who-am-I and sign-out (UC-ASS-03), password change (UC-ASS-01)
 * and account recovery (UC-ASS-02). The session token goes back in the JSON body and is sent on
 * every later call as `Authorization: Bearer <token>` (no cookies).
 */
@ApiTags('Sign-in and sessions')
@Controller('auth')
export class AuthenticationController {
  constructor(
    private readonly auth: AuthenticationService,
    private readonly ownSession: OwnSessionService,
    private readonly credentials: CredentialService,
    private readonly recovery: RecoveryService,
  ) {}

  @Post('sessions')
  @Public('UC-ASS-03')
  @RateLimit(20, 60)
  @PublicDoc('UC-ASS-03', 'Sign in')
  @ApiZodBody(signInSchema)
  @HttpCode(HttpStatus.CREATED)
  async signIn(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const parsed = signInSchema.safeParse(body);
    // Never echo the request back: it contains the password.
    if (!parsed.success) throw new BadRequestException({ error: 'InvalidRequest', fields: [...new Set(parsed.error.issues.map((i) => i.path.join('.')))] });

    const ua = req.headers['user-agent'];
    // Only HTTP Basic counts here (an app signing its user in); a stale Bearer token is ignored.
    const basic = parseBasic(req.headers.authorization);
    const result = await this.auth.authenticateUser({
      email: parsed.data.email,
      password: parsed.data.password,
      serviceCode: parsed.data.service ?? null,
      serviceCredentials: typeof basic === 'object' ? basic : basic === 'malformed' ? 'malformed' : null,
      client: { ip: clientIp(req), userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null },
    });

    res.setHeader('Cache-Control', 'no-store');
    switch (result.outcome) {
      case 'Authenticated':
        return {
          token: result.token,
          sessionId: result.sessionId,
          idleExpiresAt: result.idleExpiresAt.toISOString(),
          absoluteExpiresAt: result.absoluteExpiresAt.toISOString(),
        };
      case 'InvalidCredentials':
        throw new HttpException({ error: 'InvalidCredentials' }, HttpStatus.UNAUTHORIZED);
      case 'Locked':
        res.setHeader('Retry-After', String(result.retryAfterSeconds));
        throw new HttpException({ error: 'AccountLocked', retryAfterSeconds: result.retryAfterSeconds }, HttpStatus.LOCKED);
      case 'NoPortalAccess':
        throw new HttpException({ error: 'NoPortalAccess' }, HttpStatus.FORBIDDEN);
      case 'ServiceUnauthenticated':
        throw new HttpException({ error: 'Unauthenticated', reason: result.reason }, HttpStatus.UNAUTHORIZED);
    }
  }

  @Delete('sessions/current')
  @UseCase('UC-ASS-03', 'ServiceUser')
  @Doc('UC-ASS-03', 'Sign out (end the current session)', 'any session, portal or app')
  signOut(@Caller() caller: UserCaller) {
    return this.ownSession.signOut(caller);
  }

  @Get('me')
  @UseCase('UC-ASS-03', 'PortalUser')
  @Doc('UC-ASS-03', 'Who am I: the signed-in user, their admin scope and session', 'any administrator (portal session)')
  whoAmI(@Caller() caller: UserCaller) {
    return this.ownSession.whoAmI(caller);
  }

  @Put('password')
  @UseCase('UC-ASS-01', 'PortalUser')
  @Doc('UC-ASS-01', 'Change own password', 'any administrator (portal session)')
  @ApiZodBody(changeSchema)
  changePassword(@Caller() caller: UserCaller, @Body() body: unknown) {
    return this.credentials.changeAuthenticationCredential(caller, body);
  }

  @Post('recovery')
  @Public('UC-ASS-02')
  @RateLimit(5, 300)
  @PublicDoc('UC-ASS-02', 'Start account recovery: send a one-time code')
  @ApiZodBody(startSchema)
  @HttpCode(HttpStatus.ACCEPTED)
  startRecovery(@Body() body: unknown, @Client() client: { ip: string | null; userAgent: string | null }) {
    return this.recovery.startAccountRecovery(body, client);
  }

  @Post('recovery/complete')
  @Public('UC-ASS-02')
  @RateLimit(10, 300)
  @PublicDoc('UC-ASS-02', 'Complete account recovery with the code and a new password')
  @ApiZodBody(completeSchema)
  @HttpCode(HttpStatus.OK)
  completeRecovery(@Body() body: unknown, @Client() client: { ip: string | null; userAgent: string | null }) {
    return this.recovery.completeAccountRecovery(body, client);
  }
}
