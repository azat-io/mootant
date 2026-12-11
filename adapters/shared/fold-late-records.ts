import type { UnitEndRecord } from './types/unit-end-record'
import type { LateRecord } from './types/late-record'

import { compareCodeUnits } from '../../core/compare-code-units'

/**
 * The end record of a unit as the fold reads and changes it.
 */
interface FoldedEnd extends UnitEndRecord {
  /**
   * Ids of the sites evaluated outside tries, sorted, or null when coverage is
   * not collected (isolated units).
   */
  covers: string[] | null

  /**
   * Site evaluations of the whole process.
   */
  total: number

  /**
   * Site evaluations outside tries.
   */
  hits: number
}

/**
 * Folds the `late` records of a unit, which its process wrote after the end
 * record, into the end record: the variables and files read after it join its
 * own, sorted; in a dry run, the sites evaluated after it join its sites, but
 * for those that a try covered, since a site among the end record's counts as
 * evaluated outside tests; and the largest count of evaluations after it adds
 * to its `hits` and `total`. The files the code changed itself stay as they
 * were at the end record. Records without an end record, which have no `late`
 * ones, are returned as they are.
 *
 * @param records - Records of the unit, in order.
 * @returns The records without the `late` ones, the end record folded.
 */
export function foldLateRecords<Item extends { kind: string }>(
  records: Item[],
): Item[] {
  let end = records.find(
    (record): record is FoldedEnd & Item => record.kind === 'end',
  )
  if (end === undefined) {
    return records
  }
  let late = records.filter(
    (record): record is LateRecord & Item => record.kind === 'late',
  )
  let tried = new Set(
    records
      .filter(
        (record): record is { covers: string[] | null; kind: 'try' } & Item =>
          record.kind === 'try',
      )
      .flatMap(record => record.covers ?? []),
  )
  let count = late.reduce((most, record) => Math.max(most, record.hits), 0)
  let folded = {
    ...end,
    covers:
      end.covers === null ?
        null
      : unite(
          end.covers,
          late.flatMap(record =>
            record.covers.filter(site => !tried.has(site)),
          ),
        ),
    environment: unite(
      end.environment,
      late.flatMap(record => record.environment),
    ),
    files: unite(
      end.files,
      late.flatMap(record => record.files),
    ),
    total: end.total + count,
    hits: end.hits + count,
  }
  return records.flatMap(record =>
    record.kind === 'late' ? [] : [record === end ? folded : record],
  )
}

/**
 * Unites two lists of names or paths.
 *
 * @param first - Names or paths.
 * @param second - More names or paths.
 * @returns Each once, sorted.
 */
function unite(first: string[], second: string[]): string[] {
  return [...new Set([...first, ...second])].toSorted(compareCodeUnits)
}
