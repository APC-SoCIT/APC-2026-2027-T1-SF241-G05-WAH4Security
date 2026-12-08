import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/use-case.decorator';

/** Liveness for the hosting platform's health check. Touches no database and reveals nothing. */
@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Get()
  @Public('HEALTH')
  @ApiOperation({ summary: 'Liveness check (not a use case)' })
  health() {
    return { status: 'ok' };
  }
}
