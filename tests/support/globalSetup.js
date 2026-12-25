import { startMemoryDatabase } from '../../scripts/memoryDatabase.js';

let database;

/** Runs once before all test files: one temporary MongoDB for the whole run. */
export async function setup(project) {
  database = await startMemoryDatabase('leaf-and-ledger-test');
  project.provide('mongodbUri', database.uri);
}

export async function teardown() {
  await database.stop();
}
