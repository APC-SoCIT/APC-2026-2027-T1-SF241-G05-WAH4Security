import { Module } from '@nestjs/common';
import { AccountStatusService } from './account-status.service';
import { ACTIVATION_DELIVERY, LoggingActivationDelivery } from './activation-delivery';
import { ActivationService } from './activation.service';
import { ProfileService } from './profile.service';
import { UserAccountService } from './user-account.service';
import { UserDirectoryService } from './user-directory.service';

/**
 * Module 1 (IAL): Governing User Identity & Accounts. No submodules.
 * Use cases: UC-IAL-01 (with account activation), UC-IAL-02, UC-IAL-03 (Figure VIIIb).
 * Service layer only (no endpoints yet): the API layer is owned by another developer.
 */
@Module({
  providers: [
    AccountStatusService,
    ActivationService,
    ProfileService,
    UserAccountService,
    UserDirectoryService,
    { provide: ACTIVATION_DELIVERY, useClass: LoggingActivationDelivery },
  ],
  exports: [AccountStatusService, ActivationService, ProfileService, UserAccountService, UserDirectoryService, ACTIVATION_DELIVERY],
})
export class IalModule {}
