import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    dir: 'src',
    testTimeout: 60_000,

    // Keeps Tesseract's answers for the run, the tests reading the same images over and over.
    globalSetup: ['src/core/node/test-reads.mts'],
    coverage: {
      enabled: false,
      include: ['src/**/*.mts', 'src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.d.ts'],
      reporter: ['text'],
    },
  },
});
