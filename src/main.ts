import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { Env } from './config/env.schema';
import { ENV } from './config/config.module';
import { configureApp } from './common/http/configure-app';

/**
 * Loads ./.env when it exists, so `pnpm start` and `pnpm start:dev` work the same on Windows,
 * macOS and Linux. Variables already set in the environment win (hosted deployments set them
 * directly and ship no .env file).
 */
function loadDotEnv(): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
}

async function bootstrap(): Promise<void> {
  loadDotEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot());
  const env = app.get<Env>(ENV);
  configureApp(app, env);
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}

void bootstrap();
