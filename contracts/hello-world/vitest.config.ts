import { defineConfig } from 'vitest/config';

// Talks to the real local network: start it first with `pnpm chain:up`.
export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 10 * 60_000,
    hookTimeout: 15 * 60_000,
    include: ['test/**/*.test.ts'],
    sequence: { concurrent: false },
  },
});
