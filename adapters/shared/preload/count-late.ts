import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { LateRecord } from '../types/late-record'

/**
 * Counts the site evaluations of a test process from the call on, which comes
 * right after its end record: it points the runtime's coverage at a counter
 * that writes a `late` record each time the count reaches a power of two, so a
 * process stopped at any time leaves more than half of the count, and, given
 * the end record's sites, one for each site evaluated for the first time that
 * they do not list.
 *
 * @param runtime - Mutant runtime of the process.
 * @param sites - Ids of the sites of the end record, or null to write only the
 *   count.
 * @param write - Writer of records.
 * @returns Function that gives the count so far.
 */
export function countLate(
  runtime: Pick<MutantRuntime, 'coverage'>,
  sites: readonly string[] | null,
  write: (record: LateRecord) => void,
): () => number {
  let known = sites === null ? null : new Set(sites)
  let count = 0
  let next = 1
  runtime.coverage = {
    add(id) {
      count += 1
      let first = known !== null && !known.has(id)
      if (count === next) {
        next *= 2
      } else if (!first) {
        return
      }
      known?.add(id)
      write({
        covers: first ? [id] : [],
        environment: [],
        kind: 'late',
        hits: count,
        files: [],
      })
    },
  }
  return () => count
}
