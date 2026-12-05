import { DynamicModule, Module } from '@nestjs/common';
import { AgaModule } from './aga/aga.module';
import { AssModule } from './ass/ass.module';
import { CommonModule } from './common/common.module';
import { ConfigModule } from './config/config.module';
import { FmgModule } from './fmg/fmg.module';
import { IalModule } from './ial/ial.module';
import { OsoModule } from './oso/oso.module';

/** The five UCD modules (CLAUDE.md section 5) plus shared infrastructure. */
export const UCD_MODULES = [IalModule, AssModule, AgaModule, FmgModule, OsoModule] as const;

@Module({})
export class AppModule {
  static forRoot(envSource?: NodeJS.ProcessEnv): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(envSource), CommonModule, ...UCD_MODULES],
    };
  }
}
