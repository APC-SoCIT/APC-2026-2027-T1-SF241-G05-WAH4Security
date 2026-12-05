import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Env } from './config/env.schema';
import { ENV } from './config/config.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule.forRoot());
  const env = app.get<Env>(ENV);
  app.enableShutdownHooks();
  await app.listen(env.PORT);
}

void bootstrap();
