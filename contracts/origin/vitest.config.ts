import { defineConfig } from 'vitest/config';

// Simulator tests: run circuits in-process through the compiled JS runtime. No chain, no proof server.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
