import type { TestProcessOutcome } from '../../adapters/shared/types/test-process-outcome'

/**
 * Creates the outcome of a test process that was started at time 0 and exited
 * with 0 at time 0.
 *
 * @param records - Records it wrote, in order.
 * @param fields - Fields that differ from that clean exit.
 * @returns What the process left behind.
 */
export function createTestProcessOutcome<Entry>(
  records: Entry[],
  fields: Partial<TestProcessOutcome<Entry>> = {},
): TestProcessOutcome<Entry> {
  return {
    lingering: false,
    signal: null,
    hung: false,
    spawned: 0,
    exited: 0,
    code: 0,
    records,
    ...fields,
  }
}
