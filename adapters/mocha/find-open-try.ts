import type { MochaRecord } from './types/mocha-record'

/**
 * Finds the try still open after the records of a unit so far: the test of the
 * last `open` record, unless a `try` of that test, by name and occurrence, came
 * after it. Mootant's tracker ends the open try before it opens another, so no
 * earlier `open` can still be open, and a `try` that Mocha's late failure of an
 * earlier test writes again leaves the open try as it is.
 *
 * @param records - Records of the unit so far.
 * @returns The `open` record of the open try, or undefined when none is open.
 */
export function findOpenTry(
  records: readonly MochaRecord[],
): Extract<MochaRecord, { kind: 'open' }> | undefined {
  let open: Extract<MochaRecord, { kind: 'open' }> | undefined
  for (let record of records) {
    if (record.kind === 'open') {
      open = record
    } else if (
      record.kind === 'try' &&
      record.name === open?.name &&
      record.occurrence === open.occurrence
    ) {
      open = undefined
    }
  }
  return open
}
