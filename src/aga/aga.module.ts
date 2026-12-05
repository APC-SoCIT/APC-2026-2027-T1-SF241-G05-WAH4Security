import { Module } from '@nestjs/common';
import { AmaModule } from './ama/ama.module';
import { ArgModule } from './arg/arg.module';
import { RtaModule } from './rta/rta.module';

/**
 * Module 3 (AGA): Governing User Access & Authorizing Services (Figure VIIIe).
 */
@Module({ imports: [AmaModule, ArgModule, RtaModule] })
export class AgaModule {}
