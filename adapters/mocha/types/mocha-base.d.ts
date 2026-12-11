import type { MochaRunner } from './mocha-runner'

/**
 * Base class of Mocha's reporters, `reporters.Base` of the project's Mocha, as
 * much of it as mootant's reporter uses.
 */
export interface MochaBase {
  /**
   * Counts the run in the runner's `stats`, through Mocha's own listeners, and
   * collects every failed test or hook in `failures`.
   */
  new (runner: MochaRunner, options: unknown): { failures: unknown[] }

  /**
   * Prints failed tests and hooks with their errors and diffs, as Mocha's
   * reporters do at the end of a run.
   */
  list(failures: unknown[]): void
}
