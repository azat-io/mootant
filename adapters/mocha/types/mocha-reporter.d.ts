import type { MochaRunner } from './mocha-runner'

/**
 * Mootant's reporter class, which Mocha makes with its runner and the run's
 * options, and whose `done` it calls once the run and the global teardown
 * ended.
 */
export type MochaReporter = new (
  runner: MochaRunner,
  options: unknown,
) => {
  /**
   * Ends the unit's records, then hands the count of failures to Mocha's
   * callback, which sets the exit code or exits.
   */
  done(failures: number, callback: (failures: number) => void): void
}
