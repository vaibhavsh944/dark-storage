import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/phase*/**/*.test.ts'],
    fileParallelism: false,
    pool: 'forks',
    testTimeout: 45000,
    hookTimeout: 45000
  }
});
