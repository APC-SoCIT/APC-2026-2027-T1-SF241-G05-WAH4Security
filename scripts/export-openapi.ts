/**
 * Writes docs/api/openapi.json from the running route table (no database connection is made).
 *   pnpm api:openapi
 */
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { buildOpenApi, configureApp } from '../src/common/http/configure-app';
import { envSchema } from '../src/config/env.schema';

async function main(): Promise<void> {
  const source = { NODE_ENV: 'development', DATABASE_URL: 'postgres://openapi@127.0.0.1:1/none', AUDIT_RELAY_INTERVAL_MS: '0', API_DOCS: '0' };
  const app = await NestFactory.create(AppModule.forRoot(source), { logger: false, abortOnError: false });
  configureApp(app, envSchema.parse(source));
  await app.init();
  const doc = buildOpenApi(app);
  doc.servers = [{ url: '/' }];
  writeFileSync('docs/api/openapi.json', JSON.stringify(doc, null, 2) + '\n');
  const ops = Object.values(doc.paths).reduce((n, p) => n + Object.keys(p).length, 0);
  console.log(`docs/api/openapi.json: ${Object.keys(doc.paths).length} paths, ${ops} operations`);
  await app.close();
}

void main();
