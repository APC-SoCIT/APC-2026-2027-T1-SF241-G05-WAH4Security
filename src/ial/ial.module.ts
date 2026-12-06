import { Module } from '@nestjs/common';
import { AccountStatusService } from './account-status.service';
import { ProfileService } from './profile.service';
import { UserAccountService } from './user-account.service';

/**
 * Module 1 (IAL): Governing User Identity & Accounts. No submodules.
 * Use cases: UC-IAL-01, UC-IAL-02, UC-IAL-03 (Figure VIIIb).
 * Service layer only (no endpoints yet): the API layer is owned by another developer.
 */
@Module({
  providers: [AccountStatusService, ProfileService, UserAccountService],
  exports: [AccountStatusService, ProfileService, UserAccountService],
})
export class IalModule {}
