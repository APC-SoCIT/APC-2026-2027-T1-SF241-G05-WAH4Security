import { BadRequestException, Body, Controller, HttpCode, HttpException, HttpStatus, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../../common/auth/use-case.decorator';
import { MAX_EMAIL_LENGTH, MAX_PASSWORD_LENGTH } from './authentication.policy';
import { AuthenticationService } from './authentication.service';

export const signInSchema = z.object({
  email: z.string().trim().min(3).max(MAX_EMAIL_LENGTH).email(),
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  /** Participating app the session is for; omit for the administrative portal. */
  service: z
    .string()
    .regex(/^[A-Z0-9]{2,32}$/)
    .optional(),
});

/** First X-Forwarded-For hop (set by Apache2 behind Cloudflare, SRS 2.x), else the socket peer. */
export function clientIp(req: Request): string | null {
  const xff = req.headers['x-forwarded-for'];
  const first = (Array.isArray(xff) ? xff[0] : xff)?.split(',')[0]?.trim();
  return first || req.socket?.remoteAddress || null;
}

/**
 * UC-ASS-03 Authenticate User (Submodule 2.1 ACM), actor: WAH Service User.
 * Public endpoint: no session or service credential is needed to sign in.
 *
 * TODO(token-delivery): the token is returned in the JSON body until the lead developers decide
 * how the portal and participating apps receive it (cookie vs header; CLAUDE.md section 8).
 */
@Controller('auth')
export class AuthenticationController {
  constructor(private readonly auth: AuthenticationService) {}

  @Post('sessions')
  @Public('UC-ASS-03')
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
}
