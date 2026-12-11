import { createRequire } from 'node:module'

import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { InputTracking } from '../../shared/types/input-tracking'
import type { MochaEnding } from '../types/mocha-ending'
import type { MochaRecord } from '../types/mocha-record'

import { compareCodeUnits } from '../../../core/compare-code-units'
import { getErrorMessage } from '../../shared/get-error-message'
import { countLate } from '../../shared/preload/count-late'

/**
 * Creates the records of a Mocha unit that no reporter event writes. An
 * uncaught error gets an `uncaught` record with the state of Mocha's runner, or
 * `none` before the runner exists, and whether the active mutant's site had
 * returned true. The end record comes once, at Mocha's `done` or else at the
 * exit, with what the code read and loaded, the site evaluations of the whole
 * process and of those outside tries, and in a dry run the ids of the sites
 * evaluated outside tries. A try still open then, as at an exit in a test,
 * writes no record, so its evaluations and sites count outside tries. The
 * process may go on after the end record, as open handles keep a plain run of
 * Mocha alive, and what comes then counts too: each variable and file the code
 * reads for the first time gets a `late` record as it is read
 * (`InputTracking.follow`), and so, in a dry run, does each site evaluated for
 * the first time that is not among the end record's sites, and the count of
 * evaluations since the end record each time it reaches a power of two
 * (`countLate`). A process stopped at any time so leaves each read and site
 * before anything that came after it, and more than half of its evaluations
 * since the end record; the main side folds these records into the end record
 * (`foldLateRecords`).
 *
 * @param options - Runtime, coverage, inputs and writer of the unit.
 * @param options.runtime - Mutant runtime of the process, set up for the unit.
 * @param options.covers - Set the runtime records the sites evaluated outside
 *   tries in, or null when the unit collects no coverage.
 * @param options.inputs - Tracking of what the code reads (`trackInputs`).
 * @param options.write - Writer of records.
 * @returns The records' writers, and the state mootant's reporter and tracker
 *   fill.
 */
export function createMochaEnding(options: {
  inputs: Pick<InputTracking, 'follow'>
  write(record: MochaRecord): void
  covers: Set<string> | null
  runtime: MutantRuntime
}): MochaEnding {
  let { runtime, covers, inputs, write } = options
  let require = createRequire(import.meta.url)
  let ended = false
  let ending: MochaEnding = {
    end(via) {
      if (ended) {
        return
      }
      ended = true
      let sites =
        covers === null ? null : (
          [...new Set([...covers, ...(ending.trying ?? [])])].toSorted(
            compareCodeUnits,
          )
        )
      let count: (() => number) | null = null
      write({
        ...inputs.follow(read => {
          write({ ...read, hits: count?.() ?? 0, kind: 'late', covers: [] })
        }),
        required: Object.keys(require.cache),
        hits: runtime.hits - ending.tried,
        reached: runtime.reached,
        total: runtime.hits,
        covers: sites,
        kind: 'end',
        via,
      })
      if (sites !== null) {
        count = countLate(runtime, sites, write)
      }
    },
    uncaught(error) {
      write({
        state: ending.runner?.state ?? 'none',
        message: getErrorMessage(error),
        reached: runtime.reached,
        kind: 'uncaught',
      })
    },
    trying: null,
    runner: null,
    tried: 0,
  }
  return ending
}
