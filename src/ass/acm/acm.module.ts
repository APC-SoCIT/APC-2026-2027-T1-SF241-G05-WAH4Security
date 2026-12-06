import { Module } from '@nestjs/common';
import { AuthenticationController } from './authentication.controller';
import { AuthenticationService } from './authentication.service';
import { CredentialService } from './credential.service';

/**
 * Submodule 2.1 (ACM): Authentication & Credential Management.
 * Use cases: UC-ASS-01, UC-ASS-02, UC-ASS-03 (Figure VIIIc). Built: UC-ASS-01 (service layer), UC-ASS-03.
 */
@Module({
  controllers: [AuthenticationController],
  providers: [AuthenticationService, CredentialService],
  exports: [AuthenticationService, CredentialService],
})
export class AcmModule {}
