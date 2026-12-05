import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';

/**
 * Shared infrastructure (CLAUDE.md section 7): relational database access, and (to come) the
 * audit writer, actor guards, decision enum and errors.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  exports: [DatabaseModule],
})
export class CommonModule {}
