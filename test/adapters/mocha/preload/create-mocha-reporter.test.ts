import type { Mock } from 'vitest'

import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

import type { MochaRunner } from '../../../../adapters/mocha/types/mocha-runner'
import type { MochaEnding } from '../../../../adapters/mocha/types/mocha-ending'
import type { MochaRecord } from '../../../../adapters/mocha/types/mocha-record'
import type { MochaBase } from '../../../../adapters/mocha/types/mocha-base'
import type { MochaTest } from '../../../../adapters/mocha/types/mocha-test'
import type { MochaUnit } from '../../../../adapters/mocha/types/mocha-unit'

import { createMochaReporter } from '../../../../adapters/mocha/preload/create-mocha-reporter'
import { createTestRuntime } from '../../../helpers/create-test-runtime'

/**
 * What a fake base keeps of a reporter.
 */
interface BaseFields {
  /**
   * Failed tests and hooks, which Mocha's base collects at `fail`.
   */
  failures: unknown[]

  /**
   * Arguments Mocha made the reporter with.
   */
  made: unknown[]
}

/**
 * A fake of the base of Mocha's reporters.
 */
type FakeBase = {
  /**
   * Prints the failures.
   */
  list: Mock<(failures: unknown[]) => void>
} & MochaBase

/**
 * Absolute path of the test file of the fake unit.
 */
const FILE = '/p/test/a.test.js'

/**
 * Makes a fake of the base of Mocha's reporters in the shape of a major: a
 * class with a static `list`, as in Mocha 12, or a function with `list` as a
 * property, as `exports.list` of Mocha 10 and 11 is.
 *
 * @param shape - `class` for the base of Mocha 12, `function` for that of Mocha
 *   10 and 11.
 * @returns The base, which collects the failures of the run.
 */
function createBase(shape: 'function' | 'class'): FakeBase {
  let list = vi.fn<(failures: unknown[]) => void>()
  if (shape === 'class') {
    /**
     * Base of Mocha 12's reporters.
     */
    class ClassBase implements BaseFields {
      /**
       * Prints the failures.
       */
      public static list = list

      /**
       * Failed tests and hooks.
       */
      public failures: unknown[] = []

      /**
       * Arguments Mocha made the reporter with.
       */
      public made: unknown[]

      /**
       * Collects the failures of the run.
       *
       * @param runner - Mocha's runner.
       * @param options - Options of the run.
       */
      public constructor(runner: MochaRunner, options: unknown) {
        this.made = [runner, options]
        runner.on('fail', (runnable: unknown) => {
          this.failures.push(runnable)
        })
      }
    }
    return ClassBase
  }

  /**
   * Base of the reporters of Mocha 10 and 11.
   *
   * @param runner - Mocha's runner.
   * @param options - Options of the run.
   */
  function FunctionBase(
    this: BaseFields,
    runner: MochaRunner,
    options: unknown,
  ): void {
    let failures: unknown[] = []
    this.failures = failures
    this.made = [runner, options]
    runner.on('fail', (runnable: unknown) => {
      failures.push(runnable)
    })
  }
  return Object.assign(FunctionBase, { list }) as never
}

/**
 * Makes mootant's reporter class for a fake Mocha, whose records go to an array
 * and whose calls to the printer, the end and Mocha's callback go to another.
 *
 * @param Base - Base of the fake Mocha's reporters.
 * @param mode - Mode of the unit.
 * @returns The class, the records, the calls and the ending.
 */
function create(
  Base: FakeBase,
  mode: MochaUnit['mode'],
): {
  Reporter: ReturnType<typeof createMochaReporter>
  records: MochaRecord[]
  ending: MochaEnding
  calls: string[]
} {
  let records: MochaRecord[] = []
  let calls: string[] = []
  let ending: MochaEnding = {
    uncaught: vi.fn<MochaEnding['uncaught']>(),
    end: via => {
      calls.push(via)
    },
    trying: null,
    runner: null,
    tried: 0,
  }
  Base.list.mockImplementation(failures => {
    calls.push(`list ${failures.length}`)
  })
  let Reporter = createMochaReporter({
    unit: { bail: false, file: FILE, root: '/p', mode },
    write: record => {
      records.push(record)
    },
    mocha: { reporters: { Base } } as never,
    runtime: createTestRuntime(),
    now: () => 0,
    ending,
  })
  return { Reporter, records, ending, calls }
}

/**
 * Makes a fake of Mocha's runner, which has begun its run.
 *
 * @returns An emitter with the fields the tracker reads, in the state of a run
 *   that began.
 */
function createRunner(): EventEmitter & MochaRunner {
  // eslint-disable-next-line unicorn/prefer-event-target -- Mocha's runners are EventEmitters.
  return Object.assign(new EventEmitter(), {
    suite: { suites: [], tests: [] },
    state: 'running' as const,
    abort: vi.fn(),
    _opts: {},
    total: 1,
  })
}

/**
 * Makes a fake of Mocha's test of `FILE`.
 *
 * @returns A test titled `t`, in the root suite, with Mocha's default timeout.
 */
function createTest(): MochaTest {
  return {
    titlePath: () => ['t'],
    retriedTest: () => {},
    timeout: () => 2000,
    type: 'test',
    file: FILE,
  }
}

describe('createMochaReporter', () => {
  it.each(['class', 'function'] as const)(
    "makes a reporter that extends a %s base of Mocha's reporters, keeps the runner, tracks the tries and prints the failures at done before it ends the records and calls back",
    shape => {
      let Base = createBase(shape)
      let { Reporter, records, ending, calls } = create(Base, 'dry')
      let runner = createRunner()
      let options = { reporterOption: {} }
      let reporter = new Reporter(runner, options)
      let test = createTest()
      runner.emit('start')
      runner.emit('test', test)
      runner.emit('fail', test, new Error('boom'))
      runner.emit('test end', test)
      runner.emit('end')
      reporter.done(1, failures => {
        calls.push(`callback ${failures}`)
      })

      expect(reporter).toBeInstanceOf(Base)
      expect(Reflect.get(reporter, 'made')).toStrictEqual([runner, options])
      expect(ending.runner).toBe(runner)
      expect(records).toStrictEqual([
        { kind: 'run' },
        { timeout: 2000, occurrence: 0, kind: 'open', file: FILE, name: 't' },
        {
          message: 'boom',
          timedOut: false,
          skipped: false,
          reached: false,
          started: true,
          occurrence: 0,
          failed: true,
          duration: 0,
          kind: 'try',
          file: FILE,
          covers: [],
          name: 't',
          hits: 0,
        },
      ])
      expect(Base.list).toHaveBeenCalledExactlyOnceWith([test])
      expect(calls).toStrictEqual(['list 1', 'done', 'callback 1'])
    },
  )

  it.each([
    ['a dry unit without failures', 'dry', []],
    ['an isolated unit', 'isolated', [new Error('boom')]],
  ] as const)('prints nothing at done in %s', (_unit, mode, errors) => {
    let Base = createBase('class')
    let { Reporter, calls } = create(Base, mode)
    let runner = createRunner()
    let reporter = new Reporter(runner, {})
    let test = createTest()
    runner.emit('start')
    runner.emit('test', test)
    for (let error of errors) {
      runner.emit('fail', test, error)
    }
    runner.emit('end')
    reporter.done(errors.length, failures => {
      calls.push(`callback ${failures}`)
    })

    expect(Base.list).not.toHaveBeenCalled()
    expect(calls).toStrictEqual(['done', `callback ${errors.length}`])
  })
})
