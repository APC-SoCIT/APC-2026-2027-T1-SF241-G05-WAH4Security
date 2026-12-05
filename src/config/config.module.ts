import { DynamicModule, Global, Module } from '@nestjs/common';
import { Env, loadEnv } from './env.schema';

export const ENV = Symbol('ENV');

@Global()
@Module({})
export class ConfigModule {
  /** Pass an explicit source in tests; production reads process.env. */
  static forRoot(source?: NodeJS.ProcessEnv): DynamicModule {
    const env: Env = loadEnv(source);
    return {
      module: ConfigModule,
      providers: [{ provide: ENV, useValue: Object.freeze(env) }],
      exports: [ENV],
    };
  }
}
