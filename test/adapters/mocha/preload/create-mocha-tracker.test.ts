import type { Mock } from 'vitest'

import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

import type { MochaRunner } from '../../../../adapters/mocha/types/mocha-runner'
import type { MochaEnding } from '../../../../adapters/mocha/types/mocha-ending'
import type { MochaRecord } from '../../../../adapters/mocha/types/mocha-record'
import type { MochaSuite } from '../../../../adapters/mocha/types/mocha-suite'
import type { MutantRuntime } from '../../../../types/adapter/mutant-runtime'
import type { MochaHook } from '../../../../adapters/mocha/types/mocha-hook'
import type { MochaTest } from '../../../../adapters/mocha/types/mocha-test'
import type { MochaUnit } from '../../../../adapters/mocha/types/mocha-unit'

import { createMochaTracker } from '../../../../adapters/mocha/preload/create-mocha-tracker'
import { createTestRuntime } from '../../../helpers/create-test-runtime'

/**
 * A fake of Mocha's runner: an emitter with the fields the tracker reads.
 */
type FakeRunner = {
  /**
   * Stops the run before its next test.
   */
  abort: Mock<() => void>
} & EventEmitter &
  MochaRunner

/**
 * Records of a unit that no reporter event writes, as mocks.
 */
interface FakeEnding extends MochaEnding {
  /**
   * Writes the end record.
   */
  end: Mock<MochaEnding['end']>
}

/**
 * A step of a fake run: an event of Mocha's runner with its arguments, or a
 * function that stands for the code of a test or hook.
 */
type Step = readonly [string, ...unknown[]] | (() => void)

/**
 * Record of a try.
 */
type TryRecord = Extract<MochaRecord, { kind: 'try' }>

/**
 * Absolute path of the test file of the fake unit.
 */
const FILE = '/p/test/a.test.js'

/**
 * Mocha's timeout of the fake tests and hooks, its default.
 */
const TIMEOUT = 2000

/**
 * Message of the failures that `--fail-hook-affected-tests` gives the tests a
 * failed `before each` hook kept from running.
 */
const AFFECTED =
  'Test skipped due to failure in hook ""before each" hook for "t1"": beforeEach at nested'

/**
 * A test of the rows on bail.
 */
let bailed = createTest(['t'])

/**
 * Another test of the rows on bail.
 */
let next = createTest(['u'])

/**
 * Tracks a fake run of a unit, writing its records to an array, with a clock
 * that the test sets.
 *
 * @param runner - Runner whose events the tracker listens to.
 * @param options - Fields of the unit that differ from an isolated unit of
 *   `FILE` without bail, and its mutant runtime, a fresh one by default.
 * @returns The records, the ending, the printer of failures, the clock, and the
 *   function the reporter's `done` calls.
 */
function track(
  runner: FakeRunner,
  options: Partial<Pick<MochaUnit, 'mode' | 'bail' | 'file'>> & {
    runtime?: MutantRuntime
  } = {},
): {
  clock: { time: number }
  records: MochaRecord[]
  list: Mock<() => void>
  ending: FakeEnding
  done(): void
} {
  let records: MochaRecord[] = []
  let list = vi.fn<() => void>()
  let clock = { time: 0 }
  let ending: FakeEnding = {
    uncaught: vi.fn<MochaEnding['uncaught']>(),
    end: vi.fn<MochaEnding['end']>(),
    trying: null,
    runner: null,
    tried: 0,
  }
  let { runtime = createTestRuntime(), ...unit } = options
  let done = createMochaTracker({
    unit: { mode: 'isolated', bail: false, file: FILE, root: '/p', ...unit },
    write: record => {
      records.push(record)
    },
    now: () => clock.time,
    runtime,
    runner,
    ending,
    list,
  })
  return { records, ending, clock, list, done }
}

/**
 * Makes a fake of Mocha's runner, idle as Mocha's is before its run.
 *
 * @param suite - Root suite, which the tracker walks at the start.
 * @param fields - Fields that differ: the tests Mocha counted, its options.
 * @returns An emitter with the fields the tracker reads.
 */
function createRunner(
  suite: MochaSuite,
  fields: Partial<Pick<MochaRunner, '_opts' | 'total'>> = {},
): FakeRunner {
  // eslint-disable-next-line unicorn/prefer-event-target -- Mocha's runners are EventEmitters.
  return Object.assign(new EventEmitter(), {
    abort: vi.fn<() => void>(),
    state: 'idle' as const,
    _opts: {},
    total: 1,
    suite,
    ...fields,
  })
}

/**
 * Builds the `try` record of a test of `FILE`, by default one that passed in an
 * isolated unit without evaluating a site.
 *
 * @param name - Full name of the test.
 * @param fields - Fields that differ.
 * @returns The record the tracker writes when such a try ends.
 */
function tried(name: string, fields: Partial<TryRecord> = {}): TryRecord {
  return {
    timedOut: false,
    skipped: false,
    reached: false,
    started: true,
    message: null,
    failed: false,
    occurrence: 0,
    covers: null,
    kind: 'try',
    duration: 0,
    file: FILE,
    hits: 0,
    name,
    ...fields,
  }
}

/**
 * Makes a fake of Mocha's test of `FILE`.
 *
 * @param titles - Titles of the test's suites and its own.
 * @param original - The test that the fake is a retry clone of, if any.
 * @returns A test with Mocha's default timeout.
 */
function createTest(titles: string[], original?: MochaTest): MochaTest {
  return {
    retriedTest: () => original,
    titlePath: () => titles,
    timeout: () => TIMEOUT,
    type: 'test',
    file: FILE,
  }
}

/**
 * Emits Mocha's events in order and calls the functions between them.
 *
 * @param runner - Runner that emits the events.
 * @param steps - Events with their arguments, and functions.
 */
function replay(runner: EventEmitter, steps: Step[]): void {
  for (let step of steps) {
    if (typeof step === 'function') {
      step()
    } else {
      runner.emit(...step)
    }
  }
}

/**
 * Evaluates a site as the mutant runtime's `hit` does: counts it, adds it to
 * the coverage set in use, and reaches the mutant at its own site.
 *
 * @param runtime - Mutant runtime of the unit.
 * @param id - Id of the site.
 */
function evaluate(runtime: MutantRuntime, id: string): void {
  runtime.hits += 1
  runtime.coverage?.add(id)
  runtime.reached ||= id === runtime.active
}

/**
 * Makes an error of Mocha's timeout.
 *
 * @returns The error, with Mocha's code.
 */
function createTimeout(): Error {
  return Object.assign(new Error('Timeout of 2000ms exceeded.\n    at a.js'), {
    code: 'ERR_MOCHA_TIMEOUT',
  })
}

/**
 * Makes a fake of Mocha's hook.
 *
 * @param originalTitle - Title Mocha gave the hook as it was defined.
 * @param timeout - Mocha's timeout of the hook.
 * @returns A hook with the fields the tracker reads.
 */
function createHook(originalTitle: string, timeout = TIMEOUT): MochaHook {
  return { timeout: () => timeout, originalTitle, type: 'hook' }
}

/**
 * Builds the `open` record of a test of `FILE` with Mocha's default timeout.
 *
 * @param name - Full name of the test.
 * @param occurrence - Earlier tests of the process with the same name.
 * @returns The record the tracker writes when the test begins.
 */
function opened(name: string, occurrence = 0): MochaRecord {
  return { timeout: TIMEOUT, kind: 'open', file: FILE, occurrence, name }
}

describe('createMochaTracker', () => {
  it('leaves the run Mocha makes up while its runner is idle, and ends the records at the real end when done came first', () => {
    let t1 = createTest(['S', 't1'])
    let suite: MochaSuite = { tests: [t1], suites: [] }
    let runner = createRunner({ suites: [suite], tests: [] })
    let { records, ending, done } = track(runner)
    replay(runner, [
      ['start'],
      ['fail', { title: 'Uncaught error outside test suite' }, new Error('x')],
      ['end'],
    ])
    /**
     * Mocha's own listener of `end` stops the runner before Mocha calls done.
     */
    runner.state = 'stopped'
    done()

    expect(records).toStrictEqual([])
    expect(ending.end).not.toHaveBeenCalled()

    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', suite],
      ['test', t1],
      ['pass', t1],
      ['test end', t1],
      ['hook', createHook('"after each" hook')],
      ['suite end', suite],
      ['suite end', runner.suite],
    ])

    expect(ending.end).not.toHaveBeenCalled()

    runner.emit('end')

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('S > t1'),
      tried('S > t1'),
    ])
    expect(ending.end).toHaveBeenCalledExactlyOnceWith('done')
  })

  it.each([
    ['dry', ['list', 'done']],
    ['isolated', ['done']],
  ] as const)(
    'ends the records at a done after the real end, printing the failures first in a %s unit',
    (mode, calls) => {
      let runner = createRunner({ suites: [], tests: [] })
      let { ending, list, done } = track(runner, { mode })
      let order: string[] = []
      list.mockImplementation(() => {
        order.push('list')
      })
      ending.end.mockImplementation(via => {
        order.push(via)
      })
      runner.state = 'running'
      replay(runner, [['start'], ['end']])

      expect(order).toStrictEqual([])

      done()

      expect(order).toStrictEqual(calls)
    },
  )

  it('ends the records at once at a done that came while the runner is still idle, as Mocha 12 calls it after a failed global setup', () => {
    let runner = createRunner({ suites: [], tests: [] })
    let { ending, list, done } = track(runner, { mode: 'dry' })
    let order: string[] = []
    list.mockImplementation(() => {
      order.push('list')
    })
    ending.end.mockImplementation(via => {
      order.push(via)
    })
    done()

    expect(order).toStrictEqual(['list', 'done'])
  })

  it("names tests by their titles, counting earlier tests of a name from the root suite, a suite's tests before its suites, with clones and tests defined later", () => {
    let first = createTest(['A', 't'])
    let second = createTest(['A', 't'])
    let clone = createTest(['A', 't'], second)
    let late = createTest(['A', 't'])
    let loose = { ...createTest(['loose']), file: undefined }
    let titled = createTest(['A > t'])
    let a: MochaSuite = { tests: [second], suites: [] }
    let runner = createRunner({
      suites: [{ tests: [first], suites: [] }, a],
      tests: [loose, titled],
    })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['test', loose],
      ['pass', loose],
      ['test end', loose],
      ['test', titled],
      ['pass', titled],
      ['test end', titled],
      ['suite', a],
      ['test', second],
      ['retry', second, new Error('attempt 1')],
      ['test', clone],
      ['pass', clone],
      ['test end', clone],
      ['test', late],
      ['pass', late],
      ['test end', late],
      ['suite end', a],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      { ...opened('loose'), file: null },
      tried('loose', { file: null }),
      opened('A > t'),
      tried('A > t'),
      opened('A > t', 2),
      opened('A > t', 2),
      tried('A > t', { occurrence: 2 }),
      opened('A > t', 3),
      tried('A > t', { occurrence: 3 }),
    ])
  })

  it('gives each try of a dry unit a set of its own for the sites it evaluates, its after each hooks included, with hits, time and beats', () => {
    let t1 = createTest(['t1'])
    let t2 = { ...createTest(['t2']), timeout: () => 300 }
    let runtime = createTestRuntime({ coverage: new Set() })
    let outside = runtime.coverage
    let runner = createRunner({ tests: [t1, t2], suites: [] })
    let { records, ending, clock } = track(runner, { mode: 'dry', runtime })
    runner.state = 'running'
    replay(runner, [
      () => {
        evaluate(runtime, 'a')
      },
      ['start'],
      ['suite', runner.suite],
      () => {
        clock.time = 10
      },
      ['test', t1],
      ['hook', createHook('"before each" hook', 500)],
      () => {
        evaluate(runtime, 'c')
        evaluate(runtime, 'b')
      },
      ['pass', t1],
      ['test end', t1],
      ['hook', createHook('"after each" hook: clean')],
      () => {
        evaluate(runtime, 'd')
        clock.time = 25
      },
      ['test', t2],
      () => {
        evaluate(runtime, 'b')
        clock.time = 26
      },
      ['pass', t2],
      ['test end', t2],
      ['suite end', runner.suite],
      () => {
        evaluate(runtime, 'e')
      },
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('t1'),
      { timeout: 500, kind: 'beat' },
      { timeout: TIMEOUT, kind: 'beat' },
      tried('t1', { covers: ['b', 'c', 'd'], duration: 15, hits: 3 }),
      { ...opened('t2'), timeout: 300 },
      tried('t2', { covers: ['b'], duration: 1, hits: 1 }),
    ])
    expect(outside).toStrictEqual(new Set(['a', 'e']))
    expect(runtime.coverage).toBe(outside)
    expect(ending.tried).toBe(4)
  })

  it('gives the ending the set of the open try of a dry unit, which an end at an exit in the test reads, and takes it back as the try closes', () => {
    let t1 = createTest(['t1'])
    let runtime = createTestRuntime({ coverage: new Set() })
    let runner = createRunner({ tests: [t1], suites: [] })
    let { ending } = track(runner, { mode: 'dry', runtime })
    let open: unknown[] = []
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['test', t1],
      () => {
        evaluate(runtime, 'a')
        open.push(ending.trying)
      },
      ['pass', t1],
      ['test end', t1],
      ['end'],
    ])

    expect(open).toStrictEqual([new Set(['a'])])
    expect(ending.trying).toBeNull()
  })

  it('collects no coverage and writes no beat in an isolated unit', () => {
    let t1 = createTest(['t1'])
    let t2 = createTest(['t2'])
    let runtime = createTestRuntime()
    let runner = createRunner({ tests: [t1, t2], suites: [] })
    let { records } = track(runner, { runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['test', t1],
      ['hook', createHook('"before each" hook')],
      () => {
        evaluate(runtime, 'a')
      },
      ['pass', t1],
      ['test end', t1],
      ['pending', t2],
      ['test end', t2],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('t1'),
      tried('t1', { hits: 1 }),
      tried('t2', { started: false, skipped: true }),
    ])
    expect(runtime.coverage).toBeNull()
  })

  it.each([
    ['the test of another test', ['test', next]],
    ['the pending of another test', ['pending', next]],
    ['suite', ['suite', { suites: [], tests: [] }]],
    ['suite end', ['suite end', { suites: [], tests: [] }]],
    ['an after all hook', ['hook', createHook('"after all" hook')]],
    ['a named before all hook', ['hook', createHook('"before all" hook: db')]],
    ['end', ['end']],
  ] as const)('writes the try at %s', (_event, step) => {
    let runtime = createTestRuntime()
    let runner = createRunner({ tests: [bailed, next], suites: [] })
    let { records } = track(runner, { runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['test', bailed],
      () => {
        evaluate(runtime, 'a')
      },
      step,
    ])

    expect(records.find(record => record.kind === 'try')).toStrictEqual(
      tried('t', { hits: 1 }),
    )
  })

  it.each([
    ['an after each hook', createHook('"after each" hook')],
    [
      'a before each hook named after another kind',
      createHook('"before each" hook: "after all" leftovers'),
    ],
  ])('keeps the try open at %s', (_hook, hook) => {
    let runner = createRunner({ tests: [bailed], suites: [] })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [['start'], ['test', bailed], ['hook', hook]])

    expect(records).toStrictEqual([{ kind: 'run' }, opened('t')])
  })

  it("fails the open try of a test once, with the first line of the error, Mocha's timeout and the reach at the failure", () => {
    let t1 = createTest(['S', 't1'])
    let t2 = createTest(['S', 't2'])
    let suite: MochaSuite = { tests: [t1, t2], suites: [] }
    let runtime = createTestRuntime({ active: 'm' })
    let runner = createRunner({ suites: [suite], tests: [] })
    let { records } = track(runner, { runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', suite],
      ['test', t1],
      ['fail', t1, createTimeout()],
      ['test end', t1],
      ['hook', createHook('"after each" hook')],
      () => {
        evaluate(runtime, 'm')
      },
      ['fail', t1, new Error('done() called multiple times in test <S t1>')],
      ['test', t2],
      ['pass', t2],
      ['test end', t2],
      ['hook', createHook('"after each" hook')],
      ['suite end', suite],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('S > t1'),
      tried('S > t1', {
        message: 'Timeout of 2000ms exceeded.',
        timedOut: true,
        failed: true,
        hits: 1,
      }),
      opened('S > t2'),
      tried('S > t2', { reached: true }),
    ])
  })

  it('opens and fails a try for a test that fails without one, as --forbid-pending fails a static pending test, and leaves the try before it', () => {
    let before = createTest(['P', 'before'])
    let body = createTest(['P', 'no body'])
    let skipped = createTest(['P', 'it.skip'])
    let runs = createTest(['P', 'runs'])
    let suite: MochaSuite = { tests: [before, body, skipped, runs], suites: [] }
    let runner = createRunner({ suites: [suite], tests: [] })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', suite],
      ['test', before],
      ['pass', before],
      ['test end', before],
      ['fail', body, new Error('Pending test forbidden')],
      ['test end', body],
      ['fail', skipped, new Error('Pending test forbidden')],
      ['test end', skipped],
      ['test', runs],
      ['hook', createHook('"before each" hook')],
      ['pass', runs],
      ['test end', runs],
      ['hook', createHook('"after each" hook')],
      ['suite end', suite],
      ['suite end', runner.suite],
      ['end'],
    ])

    let forbidden = { message: 'Pending test forbidden', failed: true }

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('P > before'),
      tried('P > before'),
      opened('P > no body'),
      tried('P > no body', forbidden),
      opened('P > it.skip'),
      tried('P > it.skip', forbidden),
      opened('P > runs'),
      tried('P > runs'),
    ])
  })

  it('writes the try of a test again, failed, at a failure after its try ended, with the reach then, unless it failed already', () => {
    let late = createTest(['D', 'twice-late'])
    let after = createTest(['D', 'next'])
    let suite: MochaSuite = { tests: [late, after], suites: [] }
    let runtime = createTestRuntime({ active: 'm' })
    let runner = createRunner({ suites: [suite], tests: [] })
    let { records, ending, clock } = track(runner, { runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', suite],
      ['test', late],
      () => {
        evaluate(runtime, 'a')
        clock.time = 3
      },
      ['pass', late],
      ['test end', late],
      ['hook', createHook('"after each" hook')],
      ['test', after],
      () => {
        evaluate(runtime, 'm')
      },
      ['fail', late, new Error('done() called multiple times in test <D>')],
      ['pass', after],
      ['test end', after],
      ['hook', createHook('"after each" hook')],
      ['fail', late, new Error('done() called multiple times again')],
      ['suite end', suite],
      ['suite end', runner.suite],
      ['end'],
    ])

    let passed = tried('D > twice-late', { duration: 3, hits: 1 })

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('D > twice-late'),
      passed,
      opened('D > next'),
      {
        ...passed,
        message: 'done() called multiple times in test <D>',
        reached: true,
        failed: true,
      },
      tried('D > next', { reached: true, hits: 1 }),
    ])
    expect(ending.tried).toBe(2)
  })

  it('fails the open try at a failure of a hook that runs for each test', () => {
    let t1 = createTest(['A', 't1'])
    let t4 = createTest(['B', 't4'])
    let a: MochaSuite = { tests: [t1], suites: [] }
    let b: MochaSuite = { tests: [t4], suites: [] }
    let hook = createHook('"before each" hook')
    let runner = createRunner({ suites: [a, b], tests: [] })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['hook', createHook('"before all" hook')],
      ['suite', a],
      ['hook', createHook('"before all" hook')],
      ['test', t1],
      ['hook', createHook('"before each" hook')],
      ['hook', hook],
      ['fail', hook, new Error('beforeEach at nested')],
      ['hook', createHook('"after each" hook')],
      ['hook', createHook('"after each" hook')],
      ['hook', createHook('"after all" hook')],
      ['suite end', a],
      ['suite', b],
      ['test', t4],
      ['hook', createHook('"before each" hook')],
      ['pass', t4],
      ['test end', t4],
      ['hook', createHook('"after each" hook')],
      ['suite end', b],
      ['hook', createHook('"after all" hook')],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('A > t1'),
      tried('A > t1', { message: 'beforeEach at nested', failed: true }),
      opened('B > t4'),
      tried('B > t4'),
    ])
  })

  it('continues the open try at the test that --fail-hook-affected-tests begins again after a failed before each hook, and fails the tests after it', () => {
    let t1 = createTest(['A', 't1'])
    let t2 = createTest(['A', 't2'])
    let t3 = createTest(['A', 'A1', 't3'])
    let a1: MochaSuite = { tests: [t3], suites: [] }
    let a: MochaSuite = { tests: [t1, t2], suites: [a1] }
    let hook = createHook('"before each" hook')
    let runner = createRunner({ suites: [a], tests: [] })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', a],
      ['test', t1],
      ['hook', hook],
      ['fail', hook, new Error('beforeEach at nested')],
      ['test', t1],
      ['fail', t1, new Error(AFFECTED)],
      ['test end', t1],
      ['test', t2],
      ['fail', t2, new Error(AFFECTED)],
      ['test end', t2],
      ['test', t3],
      ['fail', t3, new Error(AFFECTED)],
      ['test end', t3],
      ['hook', createHook('"after each" hook')],
      ['hook', createHook('"after all" hook')],
      ['suite end', a],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('A > t1'),
      tried('A > t1', { message: 'beforeEach at nested', failed: true }),
      opened('A > t2'),
      tried('A > t2', { message: AFFECTED, failed: true }),
      opened('A > A1 > t3'),
      tried('A > A1 > t3', { message: AFFECTED, failed: true }),
    ])
  })

  it("writes a hook record at a failure of a hook that runs once, with Mocha's timeout and the reach, and no try for the tests it kept from running", () => {
    let t1 = createTest(['A', 't1'])
    let t4 = createTest(['B', 't4'])
    let a: MochaSuite = { tests: [t1], suites: [] }
    let b: MochaSuite = { tests: [t4], suites: [] }
    let before = createHook('"before all" hook: second')
    let after = createHook('"after all" hook')
    let runtime = createTestRuntime({ active: 'm' })
    let runner = createRunner({ suites: [a, b], tests: [] })
    let { records } = track(runner, { runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', a],
      ['hook', before],
      ['fail', before, createTimeout()],
      ['hook', createHook('"after all" hook')],
      ['suite end', a],
      ['suite', b],
      ['test', t4],
      () => {
        evaluate(runtime, 'm')
      },
      ['pass', t4],
      ['test end', t4],
      ['hook', after],
      ['fail', after, new Error('after at nested')],
      ['suite end', b],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      {
        message: 'Timeout of 2000ms exceeded.',
        type: 'before all',
        timedOut: true,
        reached: false,
        kind: 'hook',
      },
      opened('B > t4'),
      tried('B > t4', { reached: true, hits: 1 }),
      {
        message: 'after at nested',
        type: 'after all',
        timedOut: false,
        reached: true,
        kind: 'hook',
      },
    ])
  })

  it("writes a stray at a failure of Mocha's phony runnable during the run, and of a hook that runs for each test while no try is open", () => {
    let t1 = createTest(['S', 't1'])
    let suite: MochaSuite = { tests: [t1], suites: [] }
    let after = createHook('"after each" hook')
    let runtime = createTestRuntime({ active: 'm' })
    let runner = createRunner({ suites: [suite], tests: [] })
    let { records } = track(runner, { runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['fail', { title: 'Uncaught error outside test suite' }, new Error('x')],
      ['suite', runner.suite],
      ['suite', suite],
      ['test', t1],
      ['pass', t1],
      ['test end', t1],
      ['hook', after],
      ['suite end', suite],
      () => {
        evaluate(runtime, 'm')
      },
      ['fail', after, new Error('done() called multiple times in hook <S>')],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      { reached: false, kind: 'stray', message: 'x' },
      opened('S > t1'),
      tried('S > t1'),
      {
        message: 'done() called multiple times in hook <S>',
        kind: 'stray',
        reached: true,
      },
    ])
  })

  it('keeps one try across the attempts Mocha retries, each written as open with its own timeout, whose failure gives way to the next attempt, adding up hits, sites and time', () => {
    let flaky = createTest(['R', 'flaky'])
    let second = { ...createTest(['R', 'flaky'], flaky), timeout: () => 300 }
    let third = { ...createTest(['R', 'flaky'], flaky), timeout: () => 400 }
    let always = createTest(['R', 'always fails'])
    let again = createTest(['R', 'always fails'], always)
    let suite: MochaSuite = { tests: [flaky, always], suites: [] }
    let runtime = createTestRuntime({ coverage: new Set(), active: 'm' })
    let runner = createRunner({ suites: [suite], tests: [] })
    let { records, clock } = track(runner, { mode: 'dry', runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', suite],
      ['test', flaky],
      ['hook', createHook('"before each" hook')],
      () => {
        evaluate(runtime, 'a')
        clock.time = 2
      },
      ['retry', flaky, createTimeout()],
      ['hook', createHook('"after each" hook')],
      ['test', second],
      ['hook', createHook('"before each" hook')],
      () => {
        evaluate(runtime, 'b')
        clock.time = 4
      },
      ['retry', second, new Error('attempt 2')],
      ['hook', createHook('"after each" hook')],
      ['test', third],
      ['hook', createHook('"before each" hook')],
      () => {
        evaluate(runtime, 'a')
        clock.time = 7
      },
      ['pass', third],
      ['test end', third],
      ['hook', createHook('"after each" hook')],
      ['test', always],
      ['hook', createHook('"before each" hook')],
      ['retry', always, new Error('always')],
      ['hook', createHook('"after each" hook')],
      ['test', again],
      ['hook', createHook('"before each" hook')],
      () => {
        evaluate(runtime, 'm')
      },
      ['fail', again, new Error('always')],
      ['test end', again],
      ['hook', createHook('"after each" hook')],
      ['suite end', suite],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records.filter(record => record.kind !== 'beat')).toStrictEqual([
      { kind: 'run' },
      opened('R > flaky'),
      { ...opened('R > flaky'), timeout: 300 },
      { ...opened('R > flaky'), timeout: 400 },
      tried('R > flaky', { covers: ['a', 'b'], duration: 7, hits: 3 }),
      opened('R > always fails'),
      opened('R > always fails'),
      tried('R > always fails', {
        message: 'always',
        covers: ['m'],
        reached: true,
        failed: true,
        hits: 1,
      }),
    ])
  })

  it('keeps a failure that an attempt Mocha retries got after its retry, as Mocha counts it', () => {
    let t = createTest(['t'])
    let clone = createTest(['t'], t)
    let runner = createRunner({ tests: [t], suites: [] })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['test', t],
      ['retry', t, new Error('attempt 1')],
      ['hook', createHook('"after each" hook')],
      ['fail', t, new Error('done() called multiple times in test <t>')],
      ['test', clone],
      ['pass', clone],
      ['test end', clone],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('t'),
      opened('t'),
      tried('t', {
        message: 'done() called multiple times in test <t>',
        failed: true,
      }),
    ])
  })

  it('keeps one try across an attempt Mocha retries after it threw a value that is not an object, which Mocha hands on as thrown', () => {
    let t = createTest(['t'])
    let clone = createTest(['t'], t)
    let runner = createRunner({ tests: [t], suites: [] })
    let { records } = track(runner)
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['test', t],
      ['retry', t, 'flaky'],
      ['hook', createHook('"after each" hook')],
      ['test', clone],
      ['pass', clone],
      ['test end', clone],
      ['end'],
    ])

    expect(records).toStrictEqual([
      { kind: 'run' },
      opened('t'),
      opened('t'),
      tried('t'),
    ])
  })

  it('skips the open try of a test that this.skip() ended, and writes a skipped try that never started for a pending test without one', () => {
    let t1 = createTest(['A', 't1'])
    let t2 = createTest(['A', 't2'])
    let t5 = createTest(['A', 't5'])
    let clone = createTest(['A', 't5'], t5)
    let t3 = createTest(['B', 't3'])
    let a: MochaSuite = { tests: [t1, t2, t5], suites: [] }
    let b: MochaSuite = { tests: [t3], suites: [] }
    let runtime = createTestRuntime({ coverage: new Set(), active: 'm' })
    let runner = createRunner({ suites: [a, b], tests: [] })
    let { records } = track(runner, { mode: 'dry', runtime })
    runner.state = 'running'
    replay(runner, [
      ['start'],
      ['suite', runner.suite],
      ['suite', a],
      ['test', t1],
      ['hook', createHook('"before each" hook')],
      ['pending', t1],
      ['test end', t1],
      ['hook', createHook('"after each" hook')],
      ['test', t2],
      ['pass', t2],
      ['test end', t2],
      ['test', t5],
      ['retry', t5, new Error('attempt 1')],
      ['test', clone],
      ['pending', clone],
      ['test end', clone],
      ['suite end', a],
      ['suite', b],
      ['hook', createHook('"before all" hook')],
      () => {
        evaluate(runtime, 'm')
      },
      ['pending', t3],
      ['test end', t3],
      ['suite end', b],
      ['suite end', runner.suite],
      ['end'],
    ])

    expect(records.filter(record => record.kind !== 'beat')).toStrictEqual([
      { kind: 'run' },
      opened('A > t1'),
      tried('A > t1', { skipped: true, covers: [] }),
      opened('A > t2'),
      tried('A > t2', { covers: [] }),
      opened('A > t5'),
      opened('A > t5'),
      tried('A > t5', { skipped: true, covers: [] }),
      tried('B > t3', {
        started: false,
        skipped: true,
        reached: true,
        covers: [],
      }),
    ])
  })

  it.each([
    [
      'a test',
      [
        ['test', bailed],
        ['fail', bailed, new Error('x')],
      ],
    ],
    ['a test without a try', [['fail', bailed, new Error('x')]]],
    [
      'a test whose try ended',
      [
        ['test', bailed],
        ['test', next],
        ['fail', bailed, new Error('x')],
      ],
    ],
    [
      'a hook that runs for each test',
      [
        ['test', bailed],
        ['fail', createHook('"after each" hook'), new Error('x')],
      ],
    ],
    [
      'a hook that runs once',
      [['fail', createHook('"before all" hook'), new Error('x')]],
    ],
  ] as const)(
    'stops the run at a failure of %s after the reach in an isolated unit with bail',
    (_failure, steps) => {
      let runner = createRunner({ tests: [bailed, next], suites: [] })
      track(runner, {
        runtime: createTestRuntime({ reached: true }),
        bail: true,
      })
      runner.state = 'running'
      replay(runner, [['start'], ...steps])

      expect(runner.abort).toHaveBeenCalledExactlyOnceWith()
    },
  )

  it.each([
    {
      step: ['fail', bailed, new Error('x')],
      when: 'before the reach',
      reached: false,
      bail: true,
    },
    {
      step: ['fail', bailed, new Error('x')],
      when: 'without bail',
      reached: true,
      bail: false,
    },
    {
      step: ['retry', bailed, new Error('x')],
      when: 'at an attempt Mocha retries',
      reached: true,
      bail: true,
    },
    {
      when: "of Mocha's phony runnable, as Mocha runs on after it",
      step: ['fail', {}, new Error('x')],
      reached: true,
      bail: true,
    },
  ] as const)(
    'does not stop the run at a failure $when',
    ({ reached, step, bail }) => {
      let runner = createRunner({ tests: [bailed], suites: [] })
      track(runner, { runtime: createTestRuntime({ reached }), bail })
      runner.state = 'running'
      replay(runner, [['start'], ['test', bailed], step])

      expect(runner.abort).not.toHaveBeenCalled()
    },
  )

  it.each([
    {
      message:
        'Mocha found no test in test/a.test.js, and --fail-zero fails such a run.',
      name: "the unit's file relative to the root",
      mode: 'isolated',
      failZero: true,
      file: FILE,
    },
    {
      message: 'Mocha found no test, and --fail-zero fails such a run.',
      name: 'no file in a unit of every file',
      mode: 'isolated',
      failZero: 1,
      file: null,
    },
    {
      message:
        'Mocha found no test in test/a.test.js, and --fail-zero fails such a run; keep files without tests out of the spec, or leave --fail-zero out.',
      name: 'what to change in a dry run',
      failZero: true,
      mode: 'dry',
      file: FILE,
    },
  ] as const)(
    'writes a hook record at the real end of a run of no test under failZero, naming $name',
    ({ failZero, message, mode, file }) => {
      let runner = createRunner(
        { suites: [], tests: [] },
        { _opts: { failZero }, total: 0 },
      )
      let { records } = track(runner, {
        runtime: createTestRuntime({ reached: true }),
        mode,
        file,
      })
      runner.state = 'running'
      replay(runner, [['start'], ['end']])

      expect(records).toStrictEqual([
        { kind: 'run' },
        {
          timedOut: false,
          reached: true,
          kind: 'hook',
          type: null,
          message,
        },
      ])
    },
  )

  it.each([
    ['without failZero', { _opts: {}, total: 0 }],
    ['of pending tests', { _opts: { failZero: true }, total: 2 }],
  ] as const)(
    'writes no hook record at the end of a run %s',
    (_run, fields) => {
      let runner = createRunner({ suites: [], tests: [] }, fields)
      let { records } = track(runner)
      runner.state = 'running'
      replay(runner, [['start'], ['end']])

      expect(records).toStrictEqual([{ kind: 'run' }])
    },
  )
})
