import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'

import viteConfig from './vite.config.ts'

/**
 * Test files whose every test runs on each major version of Jest. A project per
 * version runs them with `MOOTANT_TEST_JEST`, so the two versions run at the
 * same time instead of one after the other.
 */
const PER_JEST_VERSION = [
  'test/adapters/jest/index.equivalence.test.ts',
  'test/adapters/jest/index.warm-safety-edges.test.ts',
  'test/adapters/jest/index.warm-safety.test.ts',
]

/**
 * Test files whose tests each run on one major version of Mocha. A project per
 * version runs them with `MOOTANT_TEST_MOCHA`, so the three versions run at the
 * same time instead of one after the other. CI's job on Node 24.11.0 runs them
 * by name, so a new file goes into its filter too.
 */
const PER_MOCHA_VERSION = ['test/adapters/mocha/index.equivalence.test.ts']

export default defineConfig(
  mergeConfig(viteConfig, {
    test: {
      projects: [
        {
          test: {
            exclude: [...PER_JEST_VERSION, ...PER_MOCHA_VERSION],
            name: 'unit',
          },
          extends: true,
        },
        ...['29', '30'].map(major => ({
          test: {
            env: { MOOTANT_TEST_JEST: major },
            include: PER_JEST_VERSION,
            name: `jest-${major}`,
          },
          extends: true,
        })),
        ...['10', '11', '12'].map(major => ({
          test: {
            env: { MOOTANT_TEST_MOCHA: major },
            include: PER_MOCHA_VERSION,
            name: `mocha-${major}`,
          },
          extends: true,
        })),
      ],
      coverage: {
        thresholds: {
          statements: 100,
          functions: 100,
          branches: 100,
          lines: 100,
        },
        include: ['adapters/**', 'cli/**', 'core/**'],
        provider: 'v8',
      },
      exclude: [...configDefaults.exclude, 'test/fixtures/**', 'docs/demo/**'],
      css: { include: [/\.css\?raw$/u] },
      testTimeout: 20_000,
    },
  }),
)
