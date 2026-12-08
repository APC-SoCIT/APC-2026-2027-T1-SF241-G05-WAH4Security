import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { Env } from '../../config/env.schema';
import { HttpErrorsFilter } from './http-errors.filter';

export const API_PREFIX = 'api/v1';

/** The OpenAPI document of every /api/v1 route (served at /api/docs, exported to docs/api/openapi.json). */
export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('WAHrden API')
    .setDescription(
      'Identity, access and module governance for the WAH ecosystem. Portal endpoints take `Authorization: Bearer <session token>` ' +
        'from POST /api/v1/auth/sessions. UC-AGA-07 and UC-IAL-03 take participating-service client credentials (HTTP Basic). ' +
        'Errors are always `{ "error": "<Code>", "fields"?: [...], "reason"?: "<Code>", "retryAfterSeconds"?: n }`.',
    )
    .setVersion('1')
    .addBearerAuth()
    .addBasicAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}

/**
 * HTTP setup shared by main.ts and the e2e tests:
 *  - every route under /api/v1;
 *  - CORS for the configured frontend origins only (never a wildcard), bearer tokens in the
 *    Authorization header (no cookies, so no credentialed CORS);
 *  - one error shape (HttpErrorsFilter) with no stack traces or request echo;
 *  - OpenAPI at /api/docs outside production, or when API_DOCS=1.
 * Rate limits are a guard registered in CommonModule.
 */
export function configureApp(app: INestApplication, env: Env): void {
  app.setGlobalPrefix(API_PREFIX);
  // Batch onboarding sends up to 500 rows; everything else is far smaller.
  (app as NestExpressApplication).useBodyParser('json', { limit: '1mb' });
  // Behind Cloudflare and Apache2: never advertise the framework.
  (app as NestExpressApplication).disable('x-powered-by');
  (app as NestExpressApplication).set('trust proxy', env.TRUST_PROXY_HOPS);
  app.enableCors({
    origin: env.CORS_ORIGINS,
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-User-Session'],
    exposedHeaders: ['Retry-After', 'Content-Disposition'],
    maxAge: 600,
  });
  app.useGlobalFilters(new HttpErrorsFilter());
  const docs = env.API_DOCS ? env.API_DOCS === '1' : env.NODE_ENV !== 'production';
  if (docs) SwaggerModule.setup('api/docs', app, () => buildOpenApi(app), { jsonDocumentUrl: 'api/docs/openapi.json' });
}
