import { Module } from '@nestjs/common';
import { FaModule } from './fa/fa.module';
import { MagModule } from './mag/mag.module';

/**
 * Module 4 (FMG): Governing Facilities & Configuring Modules (Figure VIIIk).
 */
@Module({ imports: [FaModule, MagModule] })
export class FmgModule {}
