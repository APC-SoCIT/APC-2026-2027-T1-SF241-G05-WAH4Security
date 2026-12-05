import { Module } from '@nestjs/common';
import { AuthenticationController } from './authentication.controller';
import { AuthenticationService } from './authentication.service';

/**
 * Submodule 2.1 (ACM): Authentication & Credential Management.
 * Use cases: UC-ASS-01, UC-ASS-02, UC-ASS-03 (Figure VIIIc). Built so far: UC-ASS-03.
 */
@Module({
  controllers: [AuthenticationController],
  providers: [AuthenticationService],
})
export class AcmModule {}
