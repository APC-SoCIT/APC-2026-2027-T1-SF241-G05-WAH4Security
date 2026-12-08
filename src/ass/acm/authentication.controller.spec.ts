import { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthenticationController, clientIp, signInSchema } from './authentication.controller';
import type { AuthenticateUserResult, AuthenticationService } from './authentication.service';
import { hashSessionToken, newSessionToken } from '../../common/auth/session-token';

describe('session tokens', () => {
  it('are 256-bit, unique, and stored only as their SHA-256', () => {
    const a = newSessionToken();
    const b = newSessionToken();
    expect(Buffer.from(a.token, 'base64url')).toHaveLength(32);
    expect(a.token).not.toEqual(b.token);
    expect(a.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.tokenHash).toBe(hashSessionToken(a.token));
    expect(a.tokenHash).not.toContain(a.token);
  });
});

describe('sign-in request validation', () => {
  it('accepts email + password, with an optional service code', () => {
    expect(signInSchema.safeParse({ email: ' a@x.org ', password: 'p' }).data?.email).toBe('a@x.org');
    expect(signInSchema.safeParse({ email: 'a@x.org', password: 'p', service: 'WAH4C' }).success).toBe(true);
  });

  it.each([
    [{ password: 'p' }],
    [{ email: 'a@x.org' }],
    [{ email: 'not-an-email', password: 'p' }],
    [{ email: 'a@x.org', password: '' }],
    [{ email: 'a@x.org', password: 'x'.repeat(1025) }],
    [{ email: 'a@x.org', password: 'p', service: 'wah4c; drop' }],
  ])('rejects %j', (body) => {
    expect(signInSchema.safeParse(body).success).toBe(false);
  });
});

describe('clientIp', () => {
  const req = (ip: string | undefined, remote = '10.0.0.9') =>
    ({ ip, headers: { 'x-forwarded-for': '203.0.113.7' }, socket: { remoteAddress: remote } }) as unknown as Request;
  it('uses the proxy-resolved req.ip, never a raw X-Forwarded-For entry; else the socket address', () => {
    expect(clientIp(req('198.51.100.4'))).toBe('198.51.100.4');
    expect(clientIp(req(undefined))).toBe('10.0.0.9');
  });
});

describe('AuthenticationController', () => {
  const run = async (result: AuthenticateUserResult, body: unknown = { email: 'a@x.org', password: 'hunter2-secret' }) => {
    const service = { authenticateUser: jest.fn().mockResolvedValue(result) } as unknown as AuthenticationService;
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => (headers[k] = v) } as unknown as Response;
    const req = { headers: { 'user-agent': 'jest' }, socket: { remoteAddress: '127.0.0.1' } } as unknown as Request;
    const ctl = new AuthenticationController(service, {} as never, {} as never, {} as never);
    try {
      return { body: await ctl.signIn(body, req, res), headers, service };
    } catch (e) {
      return { error: e as HttpException, headers, service };
    }
  };

  it('returns the token once, with no-store caching', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const r = await run({ outcome: 'Authenticated', token: 'tok', sessionId: 's1', idleExpiresAt: now, absoluteExpiresAt: now });
    expect(r.body).toEqual({ token: 'tok', sessionId: 's1', idleExpiresAt: now.toISOString(), absoluteExpiresAt: now.toISOString() });
    expect(r.headers['Cache-Control']).toBe('no-store');
  });

  it('maps invalid credentials to 401 with a generic body', async () => {
    const r = await run({ outcome: 'InvalidCredentials' });
    expect(r.error!.getStatus()).toBe(401);
    expect(r.error!.getResponse()).toEqual({ error: 'InvalidCredentials' });
  });

  it('maps a lockout to 423 with Retry-After', async () => {
    const r = await run({ outcome: 'Locked', retryAfterSeconds: 600 });
    expect(r.error!.getStatus()).toBe(423);
    expect(r.headers['Retry-After']).toBe('600');
  });

  it('rejects invalid input with 400 without echoing the password or calling the use case', async () => {
    const r = await run({ outcome: 'InvalidCredentials' }, { email: 'bad', password: 'hunter2-secret' });
    expect(r.error!.getStatus()).toBe(400);
    expect(JSON.stringify(r.error!.getResponse())).not.toContain('hunter2');
    expect(r.service.authenticateUser).not.toHaveBeenCalled();
  });
});
