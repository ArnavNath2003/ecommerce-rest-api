import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Starts one temporary MongoDB for the whole run (tests/support/globalSetup.js).
    globalSetup: './tests/support/globalSetup.js',
    // The test files share that database, so they run one after another.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      reporter: ['text'],
      thresholds: { lines: 85, statements: 85, functions: 85, branches: 80 },
    },
  },
});
