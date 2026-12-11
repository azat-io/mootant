import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { MochaReporter } from '../types/mocha-reporter'
import type { MochaRunner } from '../types/mocha-runner'
import type { MochaEnding } from '../types/mocha-ending'
import type { MochaRecord } from '../types/mocha-record'
import type { MochaClass } from '../types/mocha-class'
import type { MochaUnit } from '../types/mocha-unit'

import { createMochaTracker } from './create-mocha-tracker'

/**
 * Creates mootant's reporter class for the project's Mocha. It extends the base
 * of Mocha's reporters, so Mocha counts the run in `runner.stats` and collects
 * the failures as for its own reporters. Mocha makes one with the runner of its
 * run, which it keeps for the records of uncaught errors, and whose events it
 * hands to the tracker of the tries (`createMochaTracker`). Mocha calls its
 * `done` once the run and the global teardown ended; it ends the unit's
 * records, then hands the count of failures to Mocha's callback. It prints
 * nothing, but the failures of a dry run, with Mocha's diffs.
 *
 * @param options - Mocha's class, unit, runtime, records and clock.
 * @param options.mocha - Mocha's class, from `lib/mocha` of the project's
 *   Mocha.
 * @param options.unit - What the process runs.
 * @param options.runtime - Mutant runtime of the process, set up for the unit.
 * @param options.ending - Records no reporter event writes, which read the
 *   runner's state.
 * @param options.write - Writer of records.
 * @param options.now - Milliseconds from the process's clock, never moved by
 *   fake timers.
 * @returns The class, which Mocha makes with its runner and options.
 */
export function createMochaReporter(options: {
  unit: Pick<MochaUnit, 'mode' | 'bail' | 'file' | 'root'>
  write(record: MochaRecord): void
  runtime: MutantRuntime
  ending: MochaEnding
  mocha: MochaClass
  now(): number
}): MochaReporter {
  let { mocha, ...tracked } = options
  let { Base } = mocha.reporters

  /**
   * Mootant's reporter of a Mocha unit.
   */
  class Reporter extends Base {
    /**
     * Ends the unit's records once Mocha's run ended too.
     */
    private readonly finish: () => void

    /**
     * Lets the base of Mocha's reporters count the run, keeps the runner and
     * starts tracking the tries.
     *
     * @param runner - Mocha's runner of the run.
     * @param reporterOptions - Options of the run, which Mocha passes to every
     *   reporter.
     */
    public constructor(runner: MochaRunner, reporterOptions: unknown) {
      super(runner, reporterOptions)
      tracked.ending.runner = runner
      this.finish = createMochaTracker({
        ...tracked,
        list: () => {
          if (this.failures.length > 0) {
            Base.list(this.failures)
          }
        },
        runner,
      })
    }

    /**
     * Ends the unit's records, then hands the count of failures to Mocha's
     * callback, which sets the exit code or exits.
     *
     * @param failures - Failures Mocha counted.
     * @param callback - Mocha's callback.
     */
    public done(failures: number, callback: (failures: number) => void): void {
      this.finish()
      callback(failures)
    }
  }

  return Reporter
}
