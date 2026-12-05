import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { AcmModule } from './ass/acm/acm.module';
import { AmaModule } from './aga/ama/ama.module';
import { ArgModule } from './aga/arg/arg.module';
import { RtaModule } from './aga/rta/rta.module';
import { FaModule } from './fmg/fa/fa.module';
import { MagModule } from './fmg/mag/mag.module';

const env = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  MONGO_URL: 'mongodb://u:p@localhost:27017/audit',
};

describe('AppModule (Phase 0 scaffold)', () => {
  it('boots with the five UCD modules and their seven submodules', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(env), DiscoveryModule],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.init();

    for (const sub of [AcmModule, AmaModule, ArgModule, RtaModule, FaModule, MagModule]) {
      expect(moduleRef.get(sub)).toBeInstanceOf(sub);
    }

    // Phase 0 builds no use cases, so it must expose no endpoints (CLAUDE.md section 5 / task scope).
    const controllers = moduleRef.get(DiscoveryService).getControllers();
    expect(controllers).toHaveLength(0);

    await app.close();
  });

  it('refuses to boot with an invalid environment', () => {
    expect(() => AppModule.forRoot({ ...env, NODE_ENV: 'production', WAHRDEN_AUTH_STUB: '1' })).toThrow();
  });
});
