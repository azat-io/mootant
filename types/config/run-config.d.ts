import type { TestAdapter } from '../adapter/test-adapter'

/**
 * Settings of `mootant run` in the configuration file. Command line options
 * win.
 */
export interface RunConfig {
  /**
   * Timeout: `ceil(factor × dry duration) + constant` milliseconds for loading
   * a test file and for each test, added up while a test file runs with a
   * mutant, or per test in the batch runs of fast mode. A mutant over it runs
   * again with twice the timeout of its whole test file and counts as a timeout
   * only when that run times out too, even when it only slows tests that pass
   * in a plain run. Defaults: factor 3, constant 250.
   */
  timeout?: { constant?: number; factor?: number }

  /**
   * Hit limit: `max(floor, factor × dry hits)` for loading a test file and for
   * each test, added up while a test file runs with a mutant, or per test in
   * the batch runs of fast mode, which send a mutant over it to a run of its
   * whole test file. A mutant over it runs its test file once more with doubled
   * time and `factor × floor` more evaluations, and counts as a timeout only
   * when that run times out too. Defaults: factor 100, floor 100000.
   */
  hitLimit?: { factor?: number; floor?: number }

  /**
   * Test runner: a built-in name (`vitest`, `jest`, `mocha` or `node-test`, no
   * options), or an adapter object that the configuration file imports, such as
   * `vitestAdapter({ config: 'vitest.unit.config.ts' })`, `jestAdapter({
   * command: 'jest --config jest.unit.js' })`, `mochaAdapter({ command: 'mocha
   * --require ts-node/register' })` or `nodeTestAdapter({ command: 'bnt' })`.
   * Detected when omitted.
   */
  runner?: TestAdapter | string

  /**
   * HTML report: true writes it to `.mootant/report.html`, a path writes it
   * there, relative to the directory of the configuration file; none when
   * omitted or false, unless `--html` asks for it.
   */
  html?: boolean | string

  /**
   * Parallel units: run one test file for several mutants at once, each run in
   * a process of its own, with Vitest, Mocha and Node Test; faster when a few
   * test files cover most mutants, but runs of one test file that share
   * something outside their processes, such as a fixed file, port or database,
   * may give false verdicts. False when omitted, so a test file runs for one
   * mutant at a time, as a plain run never runs a test file twice at once.
   */
  parallelUnits?: boolean

  /**
   * Incremental mode: reuse a cached verdict while the declaration of its
   * mutant, what that uses in its file and what its test file reads outside the
   * mutated files stay the same, even after changes elsewhere, which may leave
   * it stale; false when omitted, so any change of a file its tests load runs
   * the mutant again.
   */
  incremental?: boolean

  /**
   * Most test files at once; the runner's own setting when omitted, or CPU
   * cores minus one for Mocha and Node Test.
   */
  concurrency?: number

  /**
   * Lowest total score that passes, 0 to 100; none when omitted.
   */
  threshold?: number

  /**
   * Paths to mutate when the command line gives none, relative to the directory
   * of the configuration file.
   */
  paths?: string[]

  /**
   * Reuse verdicts of earlier runs whose code, tests and settings are
   * unchanged; true when omitted.
   */
  cache?: boolean

  /**
   * Fast mode: try runtime mutants in batch runs first and accept their kills,
   * which may be false; false when omitted, so every covered mutant is decided
   * on a fresh module graph.
   */
  fast?: boolean
}
