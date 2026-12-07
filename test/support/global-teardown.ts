import { MongoHandle, PgHandle, stopMongo, stopPostgres } from './infra';

export default async function globalTeardown(): Promise<void> {
  const infra = (globalThis as Record<string, unknown>).__WAHRDEN_INFRA__ as
    | { pg: PgHandle; mongo?: MongoHandle }
    | undefined;
  if (!infra) return;
  await Promise.allSettled([stopPostgres(infra.pg), ...(infra.mongo ? [stopMongo(infra.mongo)] : [])]);
}
