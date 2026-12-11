import type { MochaTimedRecord } from '../../adapters/mocha/types/mocha-timed-record'

/**
 * Creates the record of a passed try of a dry unit of Mocha that evaluated no
 * site, of a test that Mocha began.
 *
 * @param fields - Fields that differ; `name` at least.
 * @returns The record.
 */
export function createMochaTry(
  fields: Pick<Extract<MochaTimedRecord, { kind: 'try' }>, 'name'> &
    Partial<Extract<MochaTimedRecord, { kind: 'try' }>>,
): Extract<MochaTimedRecord, { kind: 'try' }> {
  return {
    timedOut: false,
    reached: false,
    skipped: false,
    started: true,
    occurrence: 0,
    message: null,
    failed: false,
    duration: 3,
    kind: 'try',
    covers: [],
    file: null,
    time: 0,
    hits: 0,
    ...fields,
  }
}
