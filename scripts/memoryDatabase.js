import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Starts a throwaway MongoDB (a real mongod run by mongodb-memory-server). Its data
 * lives in a temporary folder that is deleted when it stops. Used by
 * "npm run dev:memory" and by the tests.
 *
 * It listens on 127.0.0.1 only, on a free port unless MEMORY_DB_PORT names one.
 */
export async function startMemoryDatabase(databaseName) {
  const port = process.env.MEMORY_DB_PORT ? Number(process.env.MEMORY_DB_PORT) : undefined;

  const server = await MongoMemoryServer.create({
    instance: { dbName: databaseName, port, args: ['--nounixsocket'] },
  });

  return {
    uri: server.getUri(databaseName),
    stop: () => server.stop(),
  };
}
