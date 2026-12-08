import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { UseCaseError, type UseCaseErrorKind } from '../use-case/errors';

/** HTTP status for each use-case error kind. */
export const STATUS_OF: Record<UseCaseErrorKind, number> = {
  Invalid: HttpStatus.BAD_REQUEST,
  Unauthenticated: HttpStatus.UNAUTHORIZED,
  Forbidden: HttpStatus.FORBIDDEN,
  NotFound: HttpStatus.NOT_FOUND,
  Conflict: HttpStatus.CONFLICT,
};

/**
 * One error shape for every response: `{ error: <fixed code>, fields?: [...], retryAfterSeconds? }`.
 * Never a stack trace, a message from a driver, or anything from the request body.
 *  - UseCaseError: its kind gives the status, its code the `error`, its field names (never values) `fields`.
 *  - HttpException: its body when it already has our shape, else a generic code for its status.
 *  - Anything else: 500 `InternalError`, logged by name only.
 */
@Catch()
export class HttpErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpErrors');

  catch(e: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    if (e instanceof UseCaseError) {
      res.status(STATUS_OF[e.kind]).json({ error: e.code, ...(e.fields?.length ? { fields: e.fields } : {}) });
      return;
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const body = e.getResponse();
      if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string' && !('statusCode' in body)) {
        res.status(status).json(body);
        return;
      }
      res.status(status).json({ error: GENERIC[status] ?? 'HttpError' });
      return;
    }
    this.logger.error(`Unhandled ${(e as Error)?.name ?? 'error'}`);
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: 'InternalError' });
  }
}

const GENERIC: Record<number, string> = {
  400: 'InvalidRequest',
  401: 'Unauthenticated',
  403: 'Forbidden',
  404: 'NotFound',
  405: 'MethodNotAllowed',
  409: 'Conflict',
  413: 'PayloadTooLarge',
  415: 'UnsupportedMediaType',
  429: 'TooManyRequests',
};
