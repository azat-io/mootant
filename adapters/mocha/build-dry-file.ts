import { stripVTControlCharacters } from 'node:util'

import type { TestProcessOutcome } from '../shared/types/test-process-outcome'
import type { MochaTimedRecord } from './types/mocha-timed-record'
import type { DryFile } from '../../types/adapter/dry-file'
import type { DryTest } from '../../types/adapter/dry-test'

import { describeExit } from '../shared/describe-exit'
import { getTestId } from '../shared/get-test-id'
import { findOpenTry } from './find-open-try'
import { foldTries } from './fold-tries'

/**
 * Markers after which Mocha prints the error that stops it before its run: of a
 * `--require` module or an option, and of its own run of the files.
 */
const MARKERS = ['ERROR:', 'Exception during run:']

/**
 * Line of carets that Node prints under the code that threw.
 */
const CARETS = /^\^+$/u

/**
 * What the dry run of one test file reported.
 */
interface DryFileReport {
  /**
   * Test that ran when the watchdog stopped the process, by id and full name,
   * or nulls outside tests; null when the process did not hang.
   */
  hung: { name: string | null; test: string | null } | null

  /**
   * Tests of the file, each with its one try, in the order they began, those
   * that skipped themselves among them (`foldTries`).
   */
  tests: DryTest[]

  /**
   * The test file, without what it depended on.
   */
  entry: DryFile
}

/**
 * Builds the dry-run report of a test file from what its unit left behind. The
 * unit's span runs from its start record to the end record of Mocha's `done`,
 * else to the last record with a time. The load runs from the start to the
 * `spec` or `load-error` record of the unit's file, else to the end of the
 * span, and the span's time outside the load and the tries counts as hooks, the
 * global fixtures included. The sites and evaluations outside tries come from
 * the end record, a failed load's too, with those after it folded in
 * (`foldLateRecords`). Tries of a test fold into the last one, as Mocha's late
 * failure of a test writes its try again with what it carried, and the ids take
 * the unit's file, never the file a record names (`foldTries`). A test that
 * skipped itself is listed with what it reached, and one that Mocha skipped
 * without beginning it is not. A process the watchdog stopped before `done`
 * hung: its test is that of the open try (`findOpenTry`). A stop after `done`
 * is no hang, as open handles keep a plain run alive after its end.
 *
 * The file failed to load with a `load-error`, a failed global setup, an
 * uncaught error before the run started, Mocha's made-up run for one included,
 * a failed suite hook, or the hook record of `--fail-zero`, each with its
 * message, in record order; an uncaught error that repeats the message of a
 * failed global setup, as Mocha 10 and 11 give one, is not repeated. Before
 * `done` and before global teardown started, a hang fails the load too, and so
 * does an exit that no `load-error`, failed global setup, or uncaught error
 * before or after the run explains: with the error it printed when the run
 * never started (`readMochaMessage`), else with how the process ended
 * (`describeExit`). Mocha goes on after its own failure for an error outside
 * tests, so such a failure explains no exit. Strays, Mocha's own failures for
 * errors outside tests and uncaught errors after the run, come last and alone
 * fail nothing.
 *
 * @param outcome - What the unit left behind, with its start record.
 * @param input - Test file, project root and what the unit printed.
 * @param input.output - End of what the process wrote to stdout and stderr.
 * @param input.root - Project root.
 * @param input.file - Absolute path of the test file.
 * @returns The test file, its tests and its hang.
 */
export function buildDryFile(
  outcome: TestProcessOutcome<MochaTimedRecord>,
  input: { output: string; root: string; file: string },
): DryFileReport {
  let { records } = outcome
  let { root, file } = input
  let start = records.find(record => record.kind === 'start')!
  let end = records.find(record => record.kind === 'end')
  let done = end?.via === 'done' ? end : undefined
  let finish =
    done?.time ??
    records.reduce(
      (time, record) => ('time' in record ? record.time : time),
      start.time,
    )
  let loaded =
    records.flatMap(record =>
      (
        (record.kind === 'spec' || record.kind === 'load-error') &&
        record.file === file
      ) ?
        [record.time]
      : [],
    )[0] ?? finish
  let tries = foldTries(records, { mutant: null, root, file })
  let tried = tries.reduce((sum, { facts }) => sum + facts.duration, 0)
  let setup = new Set(
    records.flatMap(record =>
      (
        record.kind === 'fixture' &&
        record.type === 'setup' &&
        record.message !== null
      ) ?
        [record.message]
      : [],
    ),
  )
  let failures: string[] = []
  let strays: string[] = []
  for (let record of records) {
    if (!('message' in record) || record.message === null) {
      continue
    }
    if (
      record.kind === 'stray' ||
      (record.kind === 'uncaught' && record.state === 'stopped')
    ) {
      strays.push(record.message)
    } else if (
      record.kind === 'load-error' ||
      record.kind === 'hook' ||
      (record.kind === 'fixture' && record.type === 'setup') ||
      (record.kind === 'uncaught' &&
        record.state !== 'running' &&
        !setup.has(record.message))
    ) {
      failures.push(record.message)
    }
  }
  let explained =
    setup.size > 0 ||
    records.some(
      record =>
        record.kind === 'load-error' ||
        (record.kind === 'uncaught' && record.state !== 'running'),
    )
  let teardown = records.some(
    record => record.kind === 'fixture' && record.type === 'teardown',
  )
  let ending: string[] = []
  if (done === undefined && !teardown) {
    if (outcome.hung) {
      ending = [describeExit(outcome)]
    } else if (!explained) {
      ending = [
        records.some(record => record.kind === 'run') ?
          describeExit(outcome)
        : readMochaMessage(outcome, input.output),
      ]
    }
  }
  let open = findOpenTry(records)
  return {
    entry: {
      ...(end !== undefined && {
        environment: end.environment,
        modified: end.modified,
      }),
      loadFailed: failures.length > 0 || ending.length > 0,
      hookDuration: Math.max(0, finish - loaded - tried),
      errors: [...failures, ...ending, ...strays],
      loadDuration: loaded - start.time,
      covers: end?.covers ?? [],
      hits: end?.hits ?? 0,
      concurrent: false,
      project: '',
      file,
    },
    hung:
      done === undefined && outcome.hung ?
        {
          test: open === undefined ? null : getTestId(root, file, open),
          name: open?.name ?? null,
        }
      : null,
    tests: tries.map(({ facts, name }) => ({
      tries: [facts],
      id: facts.test,
      project: '',
      line: null,
      name,
      file,
    })),
  }
}

/**
 * Reads the message of a Mocha process that exited before its runner ran from
 * what it printed, with ANSI codes stripped, after the last `ERROR:` or
 * `Exception during run:` marker when there is one: the line after the last
 * line of carets, since Node prints the code that threw with a caret under it
 * right before the error, as in its report of an error nothing caught; else the
 * rest of the marker's line, or the next line that is not empty when the rest
 * is, since Mocha prints the whole error object after the marker; else, with no
 * marker, the last line that is not empty. Without such a line, it names the
 * exit code, or how the process ended without one (`describeExit`).
 *
 * @param outcome - How the process ended.
 * @param output - End of what the process wrote to stdout and stderr.
 * @returns The error, else a sentence that says how the process ended.
 */
function readMochaMessage(
  outcome: TestProcessOutcome<MochaTimedRecord>,
  output: string,
): string {
  let text = stripVTControlCharacters(output)
  let after = Math.max(
    ...MARKERS.map(marker => {
      let index = text.lastIndexOf(marker)
      return index === -1 ? -1 : index + marker.length
    }),
  )
  let lines = text
    .slice(Math.max(after, 0))
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
  let caret = lines.findLastIndex(line => CARETS.test(line))
  let message = after === -1 ? lines.at(-1) : lines[0]
  if (caret !== -1) {
    message = lines[caret + 1]
  }
  if (message !== undefined) {
    return message
  }
  return outcome.code === null ?
      describeExit(outcome)
    : `Mocha exited with code ${outcome.code} before it ran a test.`
}
