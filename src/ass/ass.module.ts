import { Module } from '@nestjs/common';
import { AcmModule } from './acm/acm.module';

/**
 * Module 2 (ASS): Authenticating Users & Securing Sessions.
 * Module-level use case: UC-ASS-04 (Figure VIIId).
 */
@Module({ imports: [AcmModule] })
export class AssModule {}
