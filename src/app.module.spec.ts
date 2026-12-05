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

    // Only use cases that have been built expose endpoints (so far: UC-ASS-03).
    const controllers = moduleRef.get(DiscoveryService).getControllers().map((c) => c.name);
    expect(controllers).toEqual(['AuthenticationController']);

    await app.close();
  });

  it('refuses to boot with an invalid environment', () => {
    expect(() => AppModule.forRoot({ ...env, NODE_ENV: 'production', WAHRDEN_AUTH_STUB: '1' })).toThrow();
  });
});
