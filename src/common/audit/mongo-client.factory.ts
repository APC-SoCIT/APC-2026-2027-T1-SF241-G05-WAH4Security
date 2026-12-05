import * as os from 'node:os';
import { MongoClient, MongoClientOptions } from 'mongodb';

/**
 * The only way WAHrden constructs a MongoDB client.
 *
 * The driver (7.x) otherwise loads its `os` adapter with a dynamic `import()`. Where dynamic
 * import is unavailable (for example Jest's VM sandbox), that load fails silently, the
 * driver sends an empty handshake `client` document, and mongod rejects every connection.
 * Passing the adapter explicitly removes that failure mode everywhere.
 */
export function createMongoClient(url: string, options: MongoClientOptions = {}): MongoClient {
  return new MongoClient(url, { ...options, runtimeAdapters: { os, ...options.runtimeAdapters } });
}
