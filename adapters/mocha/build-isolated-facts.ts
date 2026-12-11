import type { TestProcessOutcome } from '../shared/types/test-process-outcome'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { MochaTimedRecord } from './types/mocha-timed-record'

import { foldTries } from './fold-tries'

/**
 * Builds the facts of an isolated Mocha unit from what its process left behind,
 * or null when nothing it left can be pinned on the mutant, which makes the
 * core plan the unit once more and then read `Error`, where a false kill would
 * raise the score with no word. An active mutant changes nothing before its
 * site first returns true (`reached`), so whatever the unit did before that, it
 * did as the dry run did. A reach counts only before the first load error and
 * before the end record of the exit: Mocha ends the process on a load error,
 * and a listener of the exit that the project added runs after mootant's, so a
 * reach in either place comes after what ended the process.
 *
 * The unit has no facts, in this order: when the process never started the unit
 * (no `start` record); when a switched file ran with its text on disk
 * (`mismatched`); when global setup failed or never ended, or an uncaught error
 * came while Mocha's runner waited to start in a run with global setup, as for
 * a `listen` that setup does not wait for, since a port or a path that another
 * unit holds fails setup whether the mutant ran or not; when the site
 * evaluations passed the hit limit with the mutant never reached; when the
 * watchdog stopped the process, or it ended, before Mocha's `done` and before
 * global teardown started, and the mutant was never reached, an end that a load
 * error or an uncaught error outside the run explains aside; and when a suite
 * hook, a stray or an uncaught error outside the run failed before the mutant
 * was reached while no test and no suite hook failed after it, since the core
 * reads such failures, an uncaught error before Mocha made its runner among
 * them, with the reach of the whole unit. A stray after the reach does not keep
 * the facts then, as the core lets no stray of a test file whose dry run had
 * one kill.
 *
 * Otherwise such a stop or end that reached the mutant is a hang or a crash
 * (`incomplete`); a stop after `done`, at the end of the grace the process gets
 * to exit, or after global teardown started is neither. The load error is the
 * first `load-error`, else the first uncaught error before Mocha made its
 * runner. The unit timed out when a suite hook did, and the hook error is then
 * the first that did, else the first failed `before all` or `after all` hook,
 * else the hook record of `--fail-zero`. The strays are Mocha's failures for
 * errors outside tests and the uncaught errors that came while its runner
 * waited to start or after it stopped, in record order. Once the mutant was
 * reached, these leave out the failures that came before the reach, since the
 * core would read them with the unit's reach, and a test or a suite hook that
 * failed after it, which kept the facts, decides. The tests are the tries
 * (`foldTries`), each with the unit's mutant, as the dry run lists them: a test
 * that skipped itself fails nothing unless its `after each` hook failed after
 * `this.skip()`. The hits are the most that any record counted, the whole
 * process's at the end. The unit lasted from its start to Mocha's `done`, else
 * to its last record with a time, and its process took from its start to the
 * unit's start, nothing when it was a spare. Inputs are left for the caller.
 *
 * @param outcome - What the process left behind.
 * @param input - Unit, its test file, the project root and how it ran.
 * @param input.mutant - Id of the unit's mutant.
 * @param input.spare - Whether a spare process, started before, ran the unit.
 * @param input.unit - Index of the unit in the plan.
 * @param input.root - Project root.
 * @param input.file - Absolute path of the test file.
 * @returns Facts of the unit, or null.
 */
export function buildIsolatedFacts(
  outcome: TestProcessOutcome<MochaTimedRecord>,
  input: {
    mutant: string
    spare: boolean
    unit: number
    root: string
    file: string
  },
): IsolatedFacts | null {
  let { records } = outcome
  let start = records.find(record => record.kind === 'start')
  let fixtures = records.filter(record => record.kind === 'fixture')
  let setup = fixtures.filter(record => record.type === 'setup')
  let uncaught = records.filter(record => record.kind === 'uncaught')
  let ending = records.findIndex(
    record =>
      record.kind === 'load-error' ||
      (record.kind === 'end' && record.via === 'exit'),
  )
  let reached = records
    .slice(0, ending === -1 ? records.length : ending)
    .some(record => record.kind === 'reached')
  if (
    start === undefined ||
    records.some(record => record.kind === 'mismatched') ||
    (setup.length > 0 &&
      (setup.every(record => record.phase !== 'end') ||
        uncaught.some(record => record.state === 'idle'))) ||
    (!reached && records.some(record => record.kind === 'crossed'))
  ) {
    return null
  }
  let end = records.find(record => record.kind === 'end')
  let done = end?.via === 'done' ? end : undefined
  let incomplete: IsolatedFacts['incomplete'] = null
  if (
    done === undefined &&
    fixtures.every(record => record.type !== 'teardown')
  ) {
    if (outcome.hung) {
      incomplete = 'hang'
    } else if (
      records.every(record => record.kind !== 'load-error') &&
      uncaught.every(record => record.state === 'running')
    ) {
      incomplete = 'crash'
    }
  }
  if (incomplete !== null && !reached) {
    return null
  }
  let hooks = records.filter(record => record.kind === 'hook')
  let tests = foldTries(records, input).map(({ facts }) => facts)
  if (
    reached &&
    [
      ...hooks,
      ...records.filter(record => record.kind === 'stray'),
      ...uncaught.filter(record => record.state !== 'running'),
    ].some(failure => !failure.reached) &&
    hooks.every(hook => !hook.reached) &&
    tests.every(test => !test.failed || !test.reached)
  ) {
    return null
  }
  /**
   * Tells whether a failure outside tests counts in the facts: in a unit that
   * reached the mutant, only one that came after the reach.
   *
   * @param failure - Record of the failure.
   * @returns Whether it counts.
   */
  function counts(failure: { reached: boolean }): boolean {
    return !reached || failure.reached
  }
  let counted = hooks.filter(counts)
  let finish =
    done?.time ??
    records.reduce(
      (time, record) => ('time' in record ? record.time : time),
      start.time,
    )
  return {
    strays: records.flatMap(record =>
      (
        (record.kind === 'stray' ||
          (record.kind === 'uncaught' &&
            (record.state === 'stopped' || record.state === 'idle'))) &&
        counts(record)
      ) ?
        [record.message]
      : [],
    ),
    hits: records.reduce((most, record) => {
      if (record.kind === 'end') {
        return Math.max(most, record.total)
      }
      return 'hits' in record ? Math.max(most, record.hits) : most
    }, 0),
    loadError:
      records.find(record => record.kind === 'load-error')?.message ??
      uncaught.find(record => record.state === 'none' && counts(record))
        ?.message ??
      null,
    hookError:
      (
        counted.find(hook => hook.timedOut) ??
        counted.find(hook => hook.type !== null) ??
        counted[0]
      )?.message ?? null,
    startup: input.spare ? 0 : Math.max(0, start.time - outcome.spawned),
    timedOut: counted.some(hook => hook.timedOut),
    duration: finish - start.time,
    unit: input.unit,
    incomplete,
    reached,
    tests,
  }
}
