import type { MochaTimedRecord } from '../../adapters/mocha/types/mocha-timed-record'

/**
 * Creates the start record of a Mocha unit whose module hooks run in the main
 * thread.
 *
 * @param fields - Fields that differ.
 * @returns The record.
 */
export function createMochaStart(
  fields: Partial<Extract<MochaTimedRecord, { kind: 'start' }>> = {},
): Extract<MochaTimedRecord, { kind: 'start' }> {
  return {
    node: 'v26.14.0',
    hooks: 'sync',
    kind: 'start',
    time: 0,
    pid: 1,
    ...fields,
  }
}
