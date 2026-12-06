import { Module } from '@nestjs/common';
import { AccessAssignmentService } from './access-assignment.service';
import { AccessModelService } from './access-model.service';

/**
 * Submodule 3.1 (AMA): Access Model & Assignment.
 * Use cases: UC-AGA-01, UC-AGA-02 (Figure VIIIf). Service layer only (no endpoints).
 */
@Module({
  providers: [AccessModelService, AccessAssignmentService],
  exports: [AccessModelService, AccessAssignmentService],
})
export class AmaModule {}
