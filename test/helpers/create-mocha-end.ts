import type { MochaTimedRecord } from '../../adapters/mocha/types/mocha-timed-record'

/**
 * Creates the end record that Mocha's `done` wrote in a dry unit that read
 * nothing and evaluated no site.
 *
 * @param fields - Fields that differ.
 * @returns The record.
 */
export function createMochaEnd(
  fields: Partial<Extract<MochaTimedRecord, { kind: 'end' }>> = {},
): Extract<MochaTimedRecord, { kind: 'end' }> {
  return {
    environment: [],
    reached: false,
    modified: [],
    required: [],
    via: 'done',
    kind: 'end',
    covers: [],
    files: [],
    total: 0,
    time: 0,
    hits: 0,
    ...fields,
  }
}
