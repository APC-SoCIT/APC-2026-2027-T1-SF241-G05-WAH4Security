import { Global, Inject, Injectable, Module, OnApplicationShutdown } from '@nestjs/common';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env.schema';
import { createDatabase, DATABASE, type Database } from './database';

/** Closes the pool when the app shuts down (app.close() or a signal with shutdown hooks on). */
@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async onApplicationShutdown(): Promise<void> {
    await this.db.destroy();
  }
}

/**
 * Relational store (PostgreSQL on Neon). Uses the pooled DATABASE_URL; migrations use the direct
 * DATABASE_URL_UNPOOLED instead. Inject with `@Inject(DATABASE) db: Database`.
 */
@Global()
@Module({
  providers: [
    { provide: DATABASE, inject: [ENV], useFactory: (env: Env): Database => createDatabase(env.DATABASE_URL) },
    DatabaseLifecycle,
  ],
  exports: [DATABASE],
})
export class DatabaseModule {}
