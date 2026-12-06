import { Module } from '@nestjs/common';
import { AuthenticationController } from './authentication.controller';
import { AuthenticationService } from './authentication.service';
import { CredentialService } from './credential.service';
import { LoggingOtpDelivery, OTP_DELIVERY } from './otp-delivery';
import { RecoveryService } from './recovery.service';

/**
 * Submodule 2.1 (ACM): Authentication & Credential Management.
 * Use cases: UC-ASS-01, UC-ASS-02, UC-ASS-03 (Figure VIIIc). Built: UC-ASS-01, UC-ASS-02 (service layer), UC-ASS-03.
 */
@Module({
  controllers: [AuthenticationController],
  providers: [
    AuthenticationService,
    CredentialService,
    RecoveryService,
    // TODO(otp-delivery): swap for the real SMTP / SMS gateway implementation.
    { provide: OTP_DELIVERY, useClass: LoggingOtpDelivery },
  ],
  exports: [AuthenticationService, CredentialService, RecoveryService],
})
export class AcmModule {}
