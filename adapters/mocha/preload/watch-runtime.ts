import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { MochaRecord } from '../types/mocha-record'

/**
 * Wraps the runtime's `hit`, which `hitAny` calls too, with two comparisons per
 * site evaluation, so the out file tells when the active mutant's site first
 * returned true (`reached`) and when the evaluations first passed the hit limit
 * (`crossed`), even when the process never reaches its exit, as when the main
 * process stops it. The `crossed` record comes before the evaluation that
 * throws, since nothing after it may run; later evaluations, which throw too,
 * write nothing.
 *
 * @param runtime - Mutant runtime of the process, set up for the unit.
 * @param write - Writer of records.
 */
export function watchRuntime(
  runtime: MutantRuntime,
  write: (record: MochaRecord) => void,
): void {
  let { hit } = runtime
  let reached = false
  runtime.hit = id => {
    if (runtime.hits === runtime.hitLimit) {
      write({ hits: runtime.hits + 1, kind: 'crossed' })
    }
    let active = hit(id)
    if (active && !reached) {
      reached = true
      write({ hits: runtime.hits, kind: 'reached' })
    }
    return active
  }
}
