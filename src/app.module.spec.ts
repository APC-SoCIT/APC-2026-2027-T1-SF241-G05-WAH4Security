import { PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryModule, DiscoveryService } from '@nestjs/core';
import { PUBLIC_KEY, USE_CASE_KEY, type UseCaseMeta } from './common/auth/use-case.decorator';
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

    // Every route declares @Public or @UseCase with at least one actor (deny by default), and a
    // service-credential actor is never mixed with user actors.
    const controllers = moduleRef.get(DiscoveryService).getControllers();
    expect(controllers.length).toBeGreaterThan(5);
    let routes = 0;
    for (const c of controllers) {
      const proto = c.metatype!.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function' || Reflect.getMetadata(PATH_METADATA, handler) === undefined) continue;
        routes += 1;
        const meta = Reflect.getMetadata(USE_CASE_KEY, handler) as UseCaseMeta | undefined;
        const isPublic = Reflect.getMetadata(PUBLIC_KEY, handler) === true;
        expect({ route: `${c.name}.${name}`, declared: isPublic || (meta?.actors.length ?? 0) > 0 }).toEqual({ route: `${c.name}.${name}`, declared: true });
        if (meta?.actors.includes('ParticipatingService')) expect(meta.actors).toEqual(['ParticipatingService']);
      }
    }
    expect(routes).toBeGreaterThanOrEqual(40);

    await app.close();
  });

  it('refuses to boot with an invalid environment', () => {
    expect(() => AppModule.forRoot({ ...env, NODE_ENV: 'production', WAHRDEN_AUTH_STUB: '1' })).toThrow();
  });
});
