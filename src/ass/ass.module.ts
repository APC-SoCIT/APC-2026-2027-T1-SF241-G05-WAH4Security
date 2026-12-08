import { SessionAdministrationController } from './session-administration.controller';
import { Module } from '@nestjs/common';
import { AcmModule } from './acm/acm.module';
import { SessionAdministrationService } from './session-administration.service';

/**
 * Module 2 (ASS): Authenticating Users & Securing Sessions.
 * Module-level use case: UC-ASS-04 (Figure VIIId).
 */
@Module({
  imports: [AcmModule],
  controllers: [SessionAdministrationController],
  providers: [SessionAdministrationService],
  exports: [SessionAdministrationService, AcmModule],
})
export class AssModule {}
