import type { MochaTimedRecord } from './types/mocha-timed-record'
import type { TryFacts } from '../../types/adapter/try-facts'

import { getTestId } from '../shared/get-test-id'

/**
 * A test of a Mocha unit with its try.
 */
interface FoldedTry {
  /**
   * The try, under the id of its test.
   */
  facts: TryFacts

  /**
   * Full name of the test: the titles of its suites and its own, joined by `>`.
   */
  name: string
}

/**
 * Folds the `try` records of a Mocha unit into one try per test, by name and
 * occurrence, in the order the tests wrote their first record: a later record
 * of a test replaces the earlier one, as Mocha's late failure of a test writes
 * its try again with the hits, sites and duration it carried. The id of each
 * test takes the unit's test file (`getTestId`), never the file a record names,
 * which for a test that a `--file` file defines is that file. A test that Mocha
 * skipped without beginning it is left out unless it failed; a test that began
 * and skipped itself keeps its try, marked so.
 *
 * @param records - Records of the unit.
 * @param input - Test file, project root and the unit's mutant.
 * @param input.mutant - Id of the mutant active in the unit, or null for the
 *   original code.
 * @param input.root - Project root.
 * @param input.file - Absolute path of the test file.
 * @returns The tests with their tries, in the order they began.
 */
export function foldTries(
  records: readonly MochaTimedRecord[],
  input: { mutant: string | null; root: string; file: string },
): FoldedTry[] {
  let tries = new Map<string, Extract<MochaTimedRecord, { kind: 'try' }>>()
  for (let record of records) {
    if (record.kind === 'try') {
      tries.set(`${record.occurrence} ${record.name}`, record)
    }
  }
  return [...tries.values()]
    .filter(record => record.started || record.failed)
    .map(record => ({
      facts: {
        test: getTestId(input.root, input.file, record),
        duration: record.duration,
        timedOut: record.timedOut,
        message: record.message,
        reached: record.reached,
        skipped: record.skipped,
        covers: record.covers,
        failed: record.failed,
        mutant: input.mutant,
        hits: record.hits,
        strays: [],
      },
      name: record.name,
    }))
}
