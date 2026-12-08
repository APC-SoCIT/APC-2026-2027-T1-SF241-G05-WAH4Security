import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Post, Put, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public, UseCase } from '../../common/auth/use-case.decorator';
import { ApiZodBody, Doc, PublicDoc } from '../../common/http/api-docs';
import { Caller, Client, clientIp } from '../../common/http/caller';
import { RateLimit } from '../../common/http/rate-limit';
import type { UserCaller } from '../../common/use-case/caller';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH } from './authentication.policy';
import { AuditService } from '../../common/audit/audit.service';
import { AuthenticationService } from './authentication.service';
import { changeSchema, CredentialService } from './credential.service';
import { OwnSessionService } from './own-session.service';
import { completeSchema, RecoveryService, startSchema } from './recovery.service';

export { clientIp };

export const signInSchema = z.object({
  email: z.string().trim().min(3).max(MAX_EMAIL_LENGTH).email(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  /** Participating app the session is for; omit for the administrative portal. */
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
    private readonly audit: AuditService,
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
    const result = await this.auth.authenticateUser({
      email: parsed.data.email,
      password: parsed.data.password,
      serviceCode: parsed.data.service ?? null,
      client: { ip: clientIp(req), userAgent: typeof ua === 'string' ? ua.slice(0, 512) : null },
    });

    res.setHeader('Cache-Control', 'no-store');
    // TEMPORARY (8 Dec 2026, to be removed once the rate-limit client address is chosen): for a
    // reserved test domain only, record how the hosting proxy presents the client address. Written
    // to the audit store only; nothing is returned to the caller.
    if (parsed.data.email.endsWith('@netdiag.example.test')) {
      const h = (k: string) => (typeof req.headers[k] === 'string' ? (req.headers[k] as string) : null);
      const xff = (h('x-forwarded-for') ?? '').split(',').map((x) => x.trim()).filter(Boolean);
      await this.audit.recordDirect({
        occurred_at: new Date(), use_case_code: 'UC-ASS-03', action: 'NetDiag', outcome: 'Denied', reason: 'NetDiag',
        actor: { type: 'User', id: null },
        target: { type: 'net_diag', id: null, xff, req_ip: req.ip ?? null, socket: req.socket?.remoteAddress ?? null,
          cf_connecting_ip: h('cf-connecting-ip'), true_client_ip: h('true-client-ip'), x_real_ip: h('x-real-ip'), rndr_id: h('rndr-id') ? 'present' : null },
        facility_id: null, session_id: null, request_id: null, before: null, after: null,
      });
    }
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
      case 'UnknownService':
        throw new BadRequestException({ error: 'UnknownService' });
    }
  }

  @Delete('sessions/current')
  @UseCase('UC-ASS-03', 'ServiceUser')
  @Doc('UC-ASS-03', 'Sign out (end the current session)', 'any signed-in user')
  signOut(@Caller() caller: UserCaller) {
    return this.ownSession.signOut(caller);
  }

  @Get('me')
  @UseCase('UC-ASS-03', 'ServiceUser')
  @Doc('UC-ASS-03', 'Who am I: the signed-in user, their admin scope and session', 'any signed-in user')
  whoAmI(@Caller() caller: UserCaller) {
    return this.ownSession.whoAmI(caller);
  }

  @Put('password')
  @UseCase('UC-ASS-01', 'ServiceUser')
  @Doc('UC-ASS-01', 'Change own password', 'any signed-in user')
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
