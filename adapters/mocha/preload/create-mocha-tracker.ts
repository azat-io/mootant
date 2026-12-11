import path from 'node:path'

import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { MochaRunner } from '../types/mocha-runner'
import type { MochaEnding } from '../types/mocha-ending'
import type { MochaRecord } from '../types/mocha-record'
import type { MochaSuite } from '../types/mocha-suite'
import type { MochaHook } from '../types/mocha-hook'
import type { MochaTest } from '../types/mocha-test'
import type { MochaUnit } from '../types/mocha-unit'

import { compareCodeUnits } from '../../../core/compare-code-units'
import { getErrorMessage } from '../../shared/get-error-message'

/**
 * Kinds of the hooks that run once for their suite; Mocha's titles of hooks
 * start with their kind in quotes, and the other kinds run for each test.
 */
const SUITE_HOOKS = ['before all', 'after all'] as const

/**
 * Code of the error Mocha fails a test or hook with when it runs past its
 * timeout.
 */
const TIMEOUT_CODE = 'ERR_MOCHA_TIMEOUT'

/**
 * `path.relative` as this module loads, since a test may replace it.
 */
let relativePath = path.relative

/**
 * A try that began and is not written yet.
 */
interface OpenTry extends TestName {
  /**
   * Ids of the sites evaluated in the try, or null when coverage is not
   * collected.
   */
  covers: Set<string> | null

  /**
   * First line of the failure, or null.
   */
  message: string | null

  /**
   * Whether the failure is that of an attempt Mocha retries, which the next
   * attempt clears and another failure of the try replaces.
   */
  provisional: boolean

  /**
   * The test, or the clone Mocha retries it with, whose attempt runs.
   */
  attempt: MochaTest

  /**
   * Whether the failure was Mocha's timeout.
   */
  timedOut: boolean

  /**
   * Whether the active mutant's site had returned true at the failure.
   */
  reached: boolean

  /**
   * Whether the test was skipped.
   */
  skipped: boolean

  /**
   * Time the try began, from the process's clock.
   */
  started: number

  /**
   * Whether the try failed.
   */
  failed: boolean

  /**
   * The test whose try it is.
   */
  test: MochaTest

  /**
   * Site evaluations of the process when the try began.
   */
  hits: number
}

/**
 * What the records of a test call it.
 */
interface TestName {
  /**
   * Absolute path of the file that defined the test, or null.
   */
  file: string | null

  /**
   * Earlier tests of the process with the same name.
   */
  occurrence: number

  /**
   * Titles of the test's suites and its own, joined by `>`.
   */
  name: string
}

/**
 * Creates the tracker of the tries of a Mocha unit, which listens to the events
 * of Mocha's runner. While the runner is still `idle`, its `start`, `fail` and
 * `end` belong to the run Mocha makes up for an uncaught error before its
 * start, which the records of uncaught errors cover, so the tracker leaves
 * them.
 *
 * At the real start it writes `run` and names every test: the titles of its
 * suites and its own, joined by `>`, with its occurrence among the earlier
 * tests of the process with that name, counted from the root suite, each
 * suite's tests before the suites inside it. A test defined later takes the
 * next occurrence of its name, and a clone Mocha retries a test with counts as
 * that test.
 *
 * A test's `test` event begins its try and writes `open` with Mocha's timeout
 * of the test; in a dry run the try gets a set of its own for the sites it
 * evaluates. The try ends, and its record is written, at the `test` or
 * `pending` of another test, at `suite`, `suite end` and `end`, and at the
 * `hook` of a hook that runs once for its suite, so the `after each` hooks of a
 * test count in its try. In a dry run every hook writes `beat` with its
 * timeout.
 *
 * A failure of a test, or of a hook that runs for each test, fails the open try
 * with whether the mutant was reached by then, unless the try failed already. A
 * test that fails with no try, as `--forbid-pending` fails a pending test, gets
 * one; one whose try ended writes its try again, failed, unless it failed
 * already. A `before all` or `after all` hook that fails writes `hook`, and any
 * other failure in the run, as of the runnable Mocha makes for an error with no
 * test or hook to charge, writes `stray`. A failed attempt that Mocha retries
 * fails the try only until the clone of the next attempt begins, which writes
 * `open` again with the clone's timeout; the second `test` that
 * `--fail-hook-affected-tests` gives a test whose `before each` hook failed
 * begins no attempt. `pending` skips the open try of its test, as `this.skip()`
 * in the test or in its `before each` hook ends a test that began, or writes a
 * skipped try that never started, as for a test that Mocha skips without
 * beginning it. In an isolated unit with bail, a failure of a test or hook
 * after the mutant was reached stops the run before its next test. Mocha's
 * failure for an error with nothing to charge does not: Mocha runs on after it,
 * and the core lets no such error of a test file whose dry run had one decide,
 * which leaves the unit to its tests.
 *
 * At the real `end`, a run of no test under Mocha's `failZero` writes `hook`,
 * as Mocha fails such a run, naming the unit's test file, if it has one,
 * relative to the root; in a dry run it also says what to change, since the
 * project's whole run passes such a file beside files with tests. Once the real
 * `end` and Mocha's `done` both came, in either order since Mocha calls `done`
 * at the end of the made-up run, the dry run prints the failures and the end
 * record is written. A `done` while the runner is still idle has no run to wait
 * for, as Mocha 12 calls it when global setup failed, so the records end
 * there.
 *
 * @param options - Runner, unit, runtime, records and clock.
 * @param options.runner - Mocha's runner of the run.
 * @param options.unit - What the process runs.
 * @param options.runtime - Mutant runtime of the process, set up for the unit,
 *   whose coverage set gets the sites evaluated outside tries.
 * @param options.ending - Records no reporter event writes, whose end record
 *   the tracker writes at `done`, and whose count of evaluations in tries and
 *   set of the sites of the open try it keeps.
 * @param options.write - Writer of records.
 * @param options.list - Prints the failures Mocha collected.
 * @param options.now - Milliseconds from the process's clock, never moved by
 *   fake timers.
 * @returns Function the reporter's `done` calls.
 */
export function createMochaTracker(options: {
  unit: Pick<MochaUnit, 'mode' | 'bail' | 'file' | 'root'>
  write(record: MochaRecord): void
  runtime: MutantRuntime
  ending: MochaEnding
  runner: MochaRunner
  now(): number
  list(): void
}): () => void {
  /**
   * Record of a try.
   */
  type TryRecord = Extract<MochaRecord, { kind: 'try' }>

  let { runtime, runner, ending, write, unit, list, now } = options
  let dry = unit.mode === 'dry'
  let outside = runtime.coverage
  let names = new WeakMap<MochaTest, TestName>()
  let written = new WeakMap<MochaTest, TryRecord>()
  let occurrences = new Map<string, number>()
  let current: OpenTry | null = null
  let ended = false
  let done = false

  /**
   * Gives a test its name and occurrence the first time it is seen.
   *
   * @param test - The test, never a clone.
   * @returns What the records call the test.
   */
  function identify(test: MochaTest): TestName {
    let known = names.get(test)
    if (known === undefined) {
      let name = test.titlePath().join(' > ')
      let occurrence = occurrences.get(name) ?? 0
      occurrences.set(name, occurrence + 1)
      known = { file: test.file ?? null, occurrence, name }
      names.set(test, known)
    }
    return known
  }

  /**
   * Names the tests of a suite, then those of the suites inside it.
   *
   * @param suite - Mocha's suite.
   */
  function walk(suite: MochaSuite): void {
    for (let test of suite.tests) {
      identify(test)
    }
    for (let child of suite.suites) {
      walk(child)
    }
  }

  /**
   * Reads a failure as the records give it.
   *
   * @param error - What the test, hook or code threw.
   * @returns Its first line, whether it was Mocha's timeout, and whether the
   *   mutant was reached by then.
   */
  function readFailure(error: unknown): {
    timedOut: boolean
    reached: boolean
    message: string
  } {
    return {
      timedOut:
        typeof error === 'object' &&
        error !== null &&
        Reflect.get(error, 'code') === TIMEOUT_CODE,
      message: getErrorMessage(error),
      reached: runtime.reached,
    }
  }

  /**
   * Stops the run before its next test, in an isolated unit with bail once a
   * failure came after the mutant was reached.
   */
  function bail(): void {
    if (unit.bail && runtime.reached) {
      runner.abort()
    }
  }

  /**
   * Writes the open try and ends it.
   */
  function close(): void {
    if (current === null) {
      return
    }
    let entry = current
    let hits = runtime.hits - entry.hits
    current = null
    runtime.coverage = outside
    ending.trying = null
    ending.tried += hits
    let record: TryRecord = {
      covers:
        entry.covers === null ?
          null
        : [...entry.covers].toSorted(compareCodeUnits),
      reached: entry.failed ? entry.reached : runtime.reached,
      duration: now() - entry.started,
      occurrence: entry.occurrence,
      timedOut: entry.timedOut,
      skipped: entry.skipped,
      message: entry.message,
      failed: entry.failed,
      name: entry.name,
      file: entry.file,
      started: true,
      kind: 'try',
      hits,
    }
    written.set(entry.test, record)
    write(record)
  }

  /**
   * Begins the try of a test, ending the open one.
   *
   * @param test - The test, or the clone Mocha retries it with.
   * @returns The try.
   */
  function open(test: MochaTest): OpenTry {
    close()
    let original = test.retriedTest() ?? test
    let covers = dry ? new Set<string>() : null
    let entry: OpenTry = {
      ...identify(original),
      hits: runtime.hits,
      provisional: false,
      timedOut: false,
      test: original,
      started: now(),
      skipped: false,
      reached: false,
      attempt: test,
      message: null,
      failed: false,
      covers,
    }
    current = entry
    runtime.coverage = covers
    ending.trying = covers
    begin(entry, test)
    return entry
  }

  /**
   * Writes that an attempt of a try begins, with the attempt's own Mocha
   * timeout, so that a dry run's watchdog counts each attempt from its start.
   *
   * @param entry - The try.
   * @param attempt - The test, or the clone Mocha retries it with.
   */
  function begin(entry: OpenTry, attempt: MochaTest): void {
    write({
      occurrence: entry.occurrence,
      timeout: attempt.timeout(),
      file: entry.file,
      name: entry.name,
      kind: 'open',
    })
  }

  /**
   * Fails a try unless it failed already; a failure of a retried attempt gives
   * way to any later one.
   *
   * @param entry - The try.
   * @param error - What failed it.
   * @param provisional - Whether Mocha retries the attempt that failed.
   */
  function fail(entry: OpenTry, error: unknown, provisional: boolean): void {
    if (entry.failed && !entry.provisional) {
      return
    }
    Object.assign(entry, readFailure(error), { failed: true, provisional })
    if (!provisional) {
      bail()
    }
  }

  /**
   * Prints the failures in a dry run and writes the end record.
   */
  function finish(): void {
    if (dry) {
      list()
    }
    ending.end('done')
  }

  runner.on('start', () => {
    if (runner.state !== 'idle') {
      write({ kind: 'run' })
      walk(runner.suite)
    }
  })

  runner.on('test', (test: MochaTest) => {
    if (current?.test !== (test.retriedTest() ?? test)) {
      open(test)
    } else if (current.attempt !== test) {
      current.attempt = test
      begin(current, test)
      if (current.provisional) {
        Object.assign(current, {
          provisional: false,
          timedOut: false,
          failed: false,
          message: null,
        })
      }
    }
  })

  runner.on('hook', (hook: MochaHook) => {
    if (findSuiteHook(hook) !== undefined) {
      close()
    }
    if (dry) {
      write({ timeout: hook.timeout(), kind: 'beat' })
    }
  })

  runner.on(
    'fail',
    (
      runnable: { type?: undefined } | MochaHook | MochaTest,
      error: unknown,
    ) => {
      if (runner.state === 'idle') {
        return
      }
      if (runnable.type === 'test') {
        let test = runnable.retriedTest() ?? runnable
        let earlier = written.get(test)
        if (current?.test === test) {
          fail(current, error, false)
        } else if (earlier === undefined) {
          fail(open(runnable), error, false)
        } else if (!earlier.failed) {
          let record: TryRecord = {
            ...earlier,
            ...readFailure(error),
            failed: true,
          }
          written.set(test, record)
          write(record)
          bail()
        }
        return
      }
      if (runnable.type === 'hook') {
        let type = findSuiteHook(runnable)
        if (type !== undefined) {
          write({ ...readFailure(error), kind: 'hook', type })
          bail()
          return
        }
        if (current !== null) {
          fail(current, error, false)
          return
        }
      }
      let { message, reached } = readFailure(error)
      write({ kind: 'stray', message, reached })
    },
  )

  runner.on('retry', (_test: MochaTest, error: unknown) => {
    fail(current!, error, true)
  })

  runner.on('pending', (test: MochaTest) => {
    let original = test.retriedTest() ?? test
    if (current?.test === original) {
      current.skipped = true
      return
    }
    close()
    let record: TryRecord = {
      ...identify(original),
      reached: runtime.reached,
      covers: dry ? [] : null,
      timedOut: false,
      started: false,
      skipped: true,
      message: null,
      failed: false,
      duration: 0,
      kind: 'try',
      hits: 0,
    }
    written.set(original, record)
    write(record)
  })

  runner.on('suite', close)

  runner.on('suite end', close)

  runner.on('end', () => {
    if (runner.state === 'idle') {
      return
    }
    close()
    if (runner.total === 0 && runner._opts.failZero) {
      let place =
        unit.file === null ?
          ''
        : ` in ${relativePath(unit.root, unit.file).replaceAll(path.sep, '/')}`
      let fix =
        dry ?
          '; keep files without tests out of the spec, or leave --fail-zero out'
        : ''
      write({
        message: `Mocha found no test${place}, and --fail-zero fails such a run${fix}.`,
        reached: runtime.reached,
        timedOut: false,
        kind: 'hook',
        type: null,
      })
    }
    ended = true
    if (done) {
      finish()
    }
  })

  return () => {
    done = true
    if (ended || runner.state === 'idle') {
      finish()
    }
  }
}

/**
 * Tells which kind of hook that runs once for its suite a hook is, from the
 * start of the title Mocha gave it.
 *
 * @param hook - Mocha's hook.
 * @returns `before all` or `after all`, or undefined for a hook that runs for
 *   each test.
 */
function findSuiteHook(
  hook: MochaHook,
): (typeof SUITE_HOOKS)[number] | undefined {
  return SUITE_HOOKS.find(type => hook.originalTitle.startsWith(`"${type}"`))
}
