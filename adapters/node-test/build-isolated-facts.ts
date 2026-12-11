import type { TestProcessOutcome } from '../shared/types/test-process-outcome'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { NodeTestRecord } from './types/node-test-record'

import { describeHookFailure } from './describe-hook-failure'
import { dropTodoErrors } from './drop-todo-errors'
import { listFileErrors } from './list-file-errors'
import { readTries } from './read-tries'

/**
 * Builds the facts of an isolated unit from what its process left behind. The
 * unit hung when the watchdog stopped it; an error that stopped the test file
 * from loading is its load error (`listFileErrors`); without that, a process
 * that did not reach its end crashed. A process that exited with 0 failed no
 * test, nor did a todo test (`readTries`). The site evaluations are the most
 * that the end record or an error record counted, so a hit limit exceeded in an
 * exit listener of the project, after the end record, shows; without an end
 * record, the most that an error record or the tries saw, so one exceeded while
 * the file loaded still shows. Uncaught errors that node:test gave to a todo
 * test count nowhere (`dropTodoErrors`); other uncaught errors outside tries
 * are strays. A process that failed with no failed test, no load error and no
 * stray failed outside its tests, as in a suite hook or teardown, which is its
 * hook error (`describeHookFailure`), unless a todo test failed and no test or
 * suite that is not todo did, since `node --test` then takes the todo test as
 * the reason; a failed root hook, which mootant's reporter records, is a hook
 * error even in a process that exited with 0, as `node --test` fails it. Inputs
 * are left for the caller.
 *
 * The unit has no facts when a switched file ran with its text on disk
 * (`mismatched`), as after a worker thread compiled it into the switch plan's
 * Babel cache: the mutant was not in place, so nothing the unit did can be
 * pinned on it, and the core plans the unit once more.
 *
 * @param outcome - What the process left behind.
 * @param input - Unit, its test file and the project root.
 * @param input.unit - Index of the unit in the plan.
 * @param input.mutant - Id of the unit's mutant.
 * @param input.file - Absolute path of the test file.
 * @param input.root - Project root.
 * @returns Facts of the unit, or null.
 */
export function buildIsolatedFacts(
  outcome: TestProcessOutcome<NodeTestRecord>,
  input: { mutant: string; unit: number; file: string; root: string },
): IsolatedFacts | null {
  if (outcome.records.some(record => record.kind === 'mismatched')) {
    return null
  }
  let records = dropTodoErrors(outcome.records)
  let tests = readTries(records, {
    passed: outcome.code === 0 && !outcome.hung,
    mutant: input.mutant,
    root: input.root,
    file: input.file,
  }).map(entry => entry.facts)
  let end = records.find(record => record.kind === 'end')
  let start = records.find(record => record.kind === 'start')
  let fileErrors = listFileErrors(records)
  let strays = fileErrors
    .filter(entry => !entry.load)
    .map(entry => entry.message)
  let loadError = fileErrors.find(entry => entry.load)?.message ?? null
  let hits = end?.total ?? tests.reduce((sum, test) => sum + test.hits, 0)
  for (let record of records) {
    if (record.kind === 'error') {
      hits = Math.max(hits, record.hits)
    }
  }
  let incomplete: IsolatedFacts['incomplete'] = null
  if (outcome.hung) {
    incomplete = 'hang'
    loadError = null
  } else if (end === undefined && loadError === null) {
    incomplete = 'crash'
  }
  let hookError: string | null = null
  if (
    incomplete === null &&
    loadError === null &&
    end !== undefined &&
    strays.length === 0 &&
    tests.every(test => !test.failed)
  ) {
    let hook = records.find(record => record.kind === 'root-hook')
    if (
      hook !== undefined ||
      (outcome.code !== 0 &&
        (records.every(record => record.kind !== 'todo' || !record.failed) ||
          records.some(record => record.kind === 'failure')))
    ) {
      hookError = describeHookFailure(outcome, hook)
    }
  }
  return {
    duration:
      end?.duration ?? tests.reduce((sum, test) => sum + test.duration, 0),
    startup:
      start === undefined ? 0 : Math.max(0, start.time - outcome.spawned),
    reached: end?.reached ?? tests.some(test => test.reached),
    unit: input.unit,
    timedOut: false,
    incomplete,
    loadError,
    hookError,
    strays,
    tests,
    hits,
  }
}
