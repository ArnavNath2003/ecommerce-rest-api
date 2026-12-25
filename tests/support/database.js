import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';

import { connectDatabase, disconnectDatabase } from '../../src/db/connect.js';
import { seedDatabase } from '../../src/db/seed.js';

/** The lowest cost bcrypt accepts: hashing stays real but takes about a millisecond. */
export const TEST_BCRYPT_ROUNDS = 4;

/**
 * Call at the top of a test file that needs MongoDB. Every test then starts from
 * the same state: the 24 catalogue products, the four demo users and nothing else.
 */
export function useDatabase() {
  beforeAll(async () => {
    await connectDatabase(inject('mongodbUri'));
  });

  beforeEach(async () => {
    const collections = Object.values(mongoose.connection.collections);
    await Promise.all(collections.map((collection) => collection.deleteMany({})));
    await seedDatabase({ bcryptRounds: TEST_BCRYPT_ROUNDS });
  });

  afterAll(async () => {
    await disconnectDatabase();
  });
}
