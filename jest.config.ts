import type { Config } from 'jest'
import nextJest from 'next/jest.js'

const createJestConfig = nextJest({ dir: './' })

const config: Config = {
  coverageProvider: 'v8',

  // 'node' is the right environment for API routes and server-side logic.
  // None of our test targets need a DOM.
  testEnvironment: 'node',

  setupFilesAfterEnv: ['<rootDir>/src/tests/setup.ts'],

  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },

  testMatch: [
    '<rootDir>/src/tests/**/*.test.ts',
    '<rootDir>/src/tests/**/*.test.tsx',
    '<rootDir>/src/tests/**/*.spec.ts',
  ],

  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/tests/**',
    '!src/app/**',           // route handlers covered by webhook.test.ts integration tests
    '!src/types/**',         // type-only files — nothing to cover
  ],

  coverageThreshold: {
    // Per-file minimums for the core utility modules we test directly.
    './src/lib/validation.ts':     { lines: 80, functions: 80, branches: 70 },
    './src/lib/utils.ts':          { lines: 90, functions: 90, branches: 80 },
    // Service has many methods; we cover the critical paths — raise as coverage grows.
    './src/lib/wablas.service.ts': { lines: 55, functions: 35 },

    // Aggregate floor. Most infrastructure (DB queries, logger, config) is mocked
    // in unit tests and has no direct coverage — raise these as integration tests are added.
    global: { lines: 40, branches: 30, statements: 40 },
  },

  // Shorten timeout for unit tests; integration tests can override per-suite.
  testTimeout: 10_000,
}

export default createJestConfig(config)
