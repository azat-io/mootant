import type { MochaTimedRecord } from './types/mocha-timed-record'
import type { ProcessWatch } from '../shared/types/process-watch'

import { findOpenTry } from './find-open-try'
import { END_GRACE } from './end-grace'

/**
 * Kinds of records written for the modules that a test or hook loads as it
 * runs, which begin no test or hook.
 */
const LOADS = new Set(['mismatched', 'served', 'load'])

/**
 * Computes the deadline of a test process of a dry run. Once Mocha's `done`
 * wrote the end record, the process has `END_GRACE` from that write to exit.
 * Before that the deadline moves on with every record: from the arrival of the
 * last one, it adds the Mocha timeout of the test whose try is open
 * (`findOpenTry`) and that of the hook Mocha began last, unless a record of
 * anything but the modules it loads came after the hook, then the test budget
 * while a try is open, else the file budget, for loading, suite hooks and
 * global fixtures. Mocha begins a test before its `before each` hooks and runs
 * the test after them, so the test's timeout counts whatever came after its
 * `open`. Each attempt of a test that Mocha retries writes an `open` of its
 * own, so the budgets count from each attempt. Before any record, the file
 * budget counts from the start of the process, when the last arrival is that
 * start. A Mocha timeout of 0, which turns it off, adds nothing, and one that a
 * body sets with `this.timeout()` is not seen.
 *
 * @param watch - Records so far, when the process started and when the last
 *   record arrived.
 * @param timeouts - Budgets of the dry run (`DryRunRequest.timeouts`).
 * @returns Epoch milliseconds.
 */
export function getDryDeadline(
  watch: ProcessWatch<MochaTimedRecord>,
  timeouts: { test: number; file: number },
): number {
  let { records } = watch
  let end = records.find(record => record.kind === 'end')
  if (end?.via === 'done') {
    return end.time + END_GRACE
  }
  let open = findOpenTry(records)
  let last = records.findLast(record => !LOADS.has(record.kind))
  return (
    watch.last +
    (open?.timeout ?? 0) +
    (last?.kind === 'beat' ? last.timeout : 0) +
    (open === undefined ? timeouts.file : timeouts.test)
  )
}
