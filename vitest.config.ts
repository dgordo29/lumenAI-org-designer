// Vitest: TypeScript unit tests under tests/ (tests/unit/** and tests/*.test.ts).
// Node's own test runner handles *.test.mjs (scripts/ and tests/), and Playwright handles tests/e2e/.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    environment: 'node',
    restoreMocks: true,
    testTimeout: 10_000,
  },
});
