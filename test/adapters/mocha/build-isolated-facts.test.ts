import { describe, expect, it } from 'vitest'

import type { TestProcessOutcome } from '../../../adapters/shared/types/test-process-outcome'
import type { MochaTimedRecord } from '../../../adapters/mocha/types/mocha-timed-record'
import type { IsolatedFacts } from '../../../types/adapter/isolated-result'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { buildIsolatedFacts } from '../../../adapters/mocha/build-isolated-facts'
import { createMochaStart } from '../../helpers/create-mocha-start'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { createMochaEnd } from '../../helpers/create-mocha-end'

/**
 * Start record of the unit, at time 100.
 */
const START = createMochaStart({ time: 100 })

/**
 * Record of the real start of Mocha's run.
 */
const RUN: MochaTimedRecord = { kind: 'run', time: 110 }

/**
 * Record of the first reach of the mutant.
 */
const REACHED: MochaTimedRecord = { kind: 'reached', time: 120, hits: 1 }

/**
 * End record that Mocha's `done` wrote, at time 300.
 */
const DONE = createMochaEnd({ reached: true, covers: null, time: 300 })

/**
 * End record that the exit wrote, at time 250, as `done` never came.
 */
const EXIT = createMochaEnd({
  reached: true,
  covers: null,
  via: 'exit',
  time: 250,
})

/**
 * How a process that the watchdog stopped ended.
 */
const HUNG = { signal: 'SIGKILL', code: null, hung: true }

/**
 * Builds the facts of unit 2, mutant `m1` on the test file `/p/a.test.js`, in a
 * process of its own.
 *
 * @param records - Records of the unit.
 * @param fields - How the process ended, when not with 0, and when it started.
 * @param spare - Whether a spare process ran the unit.
 * @returns The facts, or null.
 */
function build(
  records: MochaTimedRecord[],
  fields: Partial<TestProcessOutcome<MochaTimedRecord>> = {},
  spare = false,
): ReturnType<typeof buildIsolatedFacts> {
  return buildIsolatedFacts(createTestProcessOutcome(records, fields), {
    file: '/p/a.test.js',
    mutant: 'm1',
    root: '/p',
    unit: 2,
    spare,
  })
}

/**
 * Makes the record of a failed suite hook, or of `--fail-zero` without a type.
 *
 * @param type - Kind of the hook, or null.
 * @param reached - Whether the mutant was reached at the failure.
 * @param timedOut - Whether the hook ran past Mocha's timeout.
 * @returns The record.
 */
function hook(
  type: 'before all' | 'after all' | null,
  reached: boolean,
  timedOut = false,
): MochaTimedRecord {
  return {
    message: `${type ?? 'no test'} failed`,
    kind: 'hook',
    time: 140,
    timedOut,
    reached,
    type,
  }
}

/**
 * Makes the record of an uncaught error.
 *
 * @param state - State of Mocha's runner, or `none`.
 * @param reached - Whether the mutant was reached when the error came.
 * @param message - First line of the error.
 * @returns The record.
 */
function uncaught(
  state: 'running' | 'stopped' | 'idle' | 'none',
  reached: boolean,
  message = `${state} error`,
): MochaTimedRecord {
  return { kind: 'uncaught', time: 145, message, reached, state }
}

/**
 * Makes a record of the global fixtures.
 *
 * @param type - Setup or teardown.
 * @param phase - Whether they started, ended or failed.
 * @param message - Message of the failure.
 * @returns The record.
 */
function fixture(
  type: 'teardown' | 'setup',
  phase: 'start' | 'error' | 'end',
  message: string | null = null,
): MochaTimedRecord {
  return { kind: 'fixture', time: 105, message, phase, type }
}

/**
 * Makes the record of a try of the test file.
 *
 * @param name - Full name of the test.
 * @param fields - Fields that differ from a passed try at time 150.
 * @returns The record.
 */
function attempt(
  name: string,
  fields: Partial<Extract<MochaTimedRecord, { kind: 'try' }>> = {},
): MochaTimedRecord {
  return createMochaTry({ covers: null, time: 150, name, ...fields })
}

/**
 * Makes the record of Mocha's failure for an error outside tests.
 *
 * @param reached - Whether the mutant was reached at the failure.
 * @param message - First line of the error.
 * @returns The record.
 */
function stray(reached: boolean, message = 'stray'): MochaTimedRecord {
  return { kind: 'stray', time: 145, message, reached }
}

/**
 * Makes the record of a try of the test `a` that failed.
 *
 * @param reached - Whether the mutant was reached at the failure.
 * @returns The record.
 */
function fail(reached: boolean): MochaTimedRecord {
  return attempt('a', { message: 'a failed', failed: true, reached })
}

/**
 * Gives the id of a test of the file.
 *
 * @param name - Full name.
 * @returns Its id.
 */
function id(name: string): string {
  return getTestId('/p', '/p/a.test.js', { occurrence: 0, name })
}

describe('buildIsolatedFacts', () => {
  it("builds the facts of a unit that ran to Mocha's done", () => {
    let facts = build(
      [
        START,
        { file: '/p/src/a.js', kind: 'served' },
        { file: '/p/a.test.js', kind: 'spec', time: 105 },
        RUN,
        attempt('a', { duration: 5, hits: 1 }),
        { kind: 'reached', time: 120, hits: 2 },
        attempt('b', {
          message: 'expected 1 to equal 2',
          reached: true,
          failed: true,
          duration: 7,
          hits: 4,
        }),
        stray(true, 'late'),
        createMochaEnd({ reached: true, covers: null, time: 300, total: 9 }),
      ],
      { spawned: 40, code: 1 },
    )

    expect(facts).toStrictEqual({
      tests: [
        {
          timedOut: false,
          reached: false,
          skipped: false,
          message: null,
          failed: false,
          test: id('a'),
          mutant: 'm1',
          covers: null,
          duration: 5,
          strays: [],
          hits: 1,
        },
        {
          message: 'expected 1 to equal 2',
          timedOut: false,
          skipped: false,
          reached: true,
          test: id('b'),
          failed: true,
          mutant: 'm1',
          covers: null,
          duration: 7,
          strays: [],
          hits: 4,
        },
      ],
      incomplete: null,
      strays: ['late'],
      timedOut: false,
      loadError: null,
      hookError: null,
      reached: true,
      duration: 200,
      startup: 60,
      hits: 9,
      unit: 2,
    })
  })

  it.each<[string, MochaTimedRecord[]]>([
    [
      'the process never started the unit',
      [{ file: '/p/src/a.js', kind: 'load' }, REACHED, fail(true), DONE],
    ],
    [
      'a switched file ran with its text on disk',
      [
        START,
        { file: '/p/src/a.js', kind: 'mismatched' },
        RUN,
        REACHED,
        fail(true),
        DONE,
      ],
    ],
  ])('has no facts when %s', (_, records) => {
    expect(build(records, { code: 1 })).toBeNull()
  })

  it.each<
    [string, MochaTimedRecord[], Partial<TestProcessOutcome<MochaTimedRecord>>]
  >([
    [
      'failed, as Mocha 12 reports before its done',
      [
        START,
        fixture('setup', 'start'),
        REACHED,
        fixture('setup', 'error', 'EADDRINUSE'),
        DONE,
      ],
      { code: 1 },
    ],
    [
      'failed, as Mocha 10 and 11 end on it',
      [
        START,
        fixture('setup', 'start'),
        REACHED,
        fixture('setup', 'error', 'EADDRINUSE'),
        uncaught('idle', true, 'EADDRINUSE'),
        EXIT,
      ],
      { code: 1 },
    ],
    [
      'failed before any reach',
      [
        START,
        fixture('setup', 'start'),
        fixture('setup', 'error', 'EADDRINUSE'),
        DONE,
      ],
      { code: 1 },
    ],
    [
      'never ended before the process exited',
      [START, fixture('setup', 'start'), REACHED, EXIT],
      {},
    ],
    [
      'never ended before the watchdog stopped the process',
      [START, fixture('setup', 'start'), REACHED],
      HUNG,
    ],
    [
      'ended, and an uncaught error came while the runner waited to start',
      [
        START,
        fixture('setup', 'start'),
        fixture('setup', 'end'),
        uncaught('idle', false, 'EADDRINUSE'),
        RUN,
        REACHED,
        fail(true),
        DONE,
      ],
      { code: 1 },
    ],
    [
      'ended after an uncaught error that came while it ran',
      [
        START,
        fixture('setup', 'start'),
        uncaught('idle', false, 'EADDRINUSE'),
        fixture('setup', 'end'),
        RUN,
        REACHED,
        fail(true),
        DONE,
      ],
      { code: 1 },
    ],
  ])(
    'has no facts, reached or not, when global setup %s',
    (_, records, fields) => {
      expect(build(records, fields)).toBeNull()
    },
  )

  it('keeps the facts of a unit whose global setup ended, and of one without global setup that had an uncaught error while the runner waited', () => {
    let setup = build(
      [
        START,
        fixture('setup', 'start'),
        fixture('setup', 'end'),
        RUN,
        REACHED,
        fail(true),
        DONE,
      ],
      { code: 1 },
    )
    let phony = build(
      [
        START,
        REACHED,
        uncaught('idle', true, 'EADDRINUSE'),
        RUN,
        attempt('a', { reached: true }),
        DONE,
      ],
      { code: 1 },
    )

    expect(setup).toMatchObject({ tests: [{ failed: true }], strays: [] })
    expect(phony).toMatchObject({ strays: ['EADDRINUSE'], incomplete: null })
  })

  it('has no facts for a crossing of the hit limit before any reach, and counts one after the reach in the hits', () => {
    let crossed: MochaTimedRecord = { kind: 'crossed', time: 130, hits: 11 }

    expect(
      build([START, RUN, crossed, fail(false), DONE], { code: 1 }),
    ).toBeNull()
    expect(build([START, RUN, REACHED, crossed], { code: 1 })).toMatchObject({
      incomplete: 'crash',
      reached: true,
      hits: 11,
    })
  })

  it('reads a stop of the watchdog before done and before global teardown started as a hang with a reach, and has no facts without one', () => {
    expect(build([START, RUN, REACHED, fail(true)], HUNG)).toMatchObject({
      tests: [{ failed: true }],
      incomplete: 'hang',
      reached: true,
    })
    expect(build([START, RUN, attempt('a')], HUNG)).toBeNull()
  })

  it('keeps every fact of a unit stopped at the end of the grace after done, or after global teardown started, and reads neither as a hang', () => {
    let grace = build(
      [START, RUN, REACHED, fail(true), DONE, uncaught('stopped', true)],
      HUNG,
    )
    let teardown = build(
      [START, RUN, REACHED, attempt('a'), fixture('teardown', 'start')],
      HUNG,
    )

    expect(grace).toMatchObject({
      tests: [{ failed: true }],
      strays: ['stopped error'],
      incomplete: null,
      duration: 200,
    })
    expect(teardown).toMatchObject({ incomplete: null, reached: true })
  })

  it.each<
    [string, MochaTimedRecord[], Partial<TestProcessOutcome<MochaTimedRecord>>]
  >([
    ['after its tests', [START, RUN, REACHED, fail(true), EXIT], { code: 1 }],
    ['before the runner started', [START, REACHED], { code: 1 }],
    [
      'on an uncaught error Mocha charged to the run',
      [START, RUN, uncaught('running', false), REACHED],
      { code: 7 },
    ],
    [
      'by a signal',
      [START, RUN, REACHED, attempt('a')],
      { signal: 'SIGKILL', code: null },
    ],
  ])(
    'reads an exit before done and before global teardown started %s as a crash with a reach, and has no facts without one',
    (_, records, fields) => {
      let unreached = records.filter(record => record !== REACHED)

      expect(build(records, fields)?.incomplete).toBe('crash')
      expect(build(unreached, fields)).toBeNull()
    },
  )

  it('reads no crash for an exit that an uncaught error outside the run explains, or one after global teardown started', () => {
    let late = build(
      [START, RUN, REACHED, attempt('a'), uncaught('stopped', true), EXIT],
      { code: 7 },
    )
    let phony = build([START, REACHED, uncaught('idle', true), EXIT], {
      code: 1,
    })
    let teardown = build([
      START,
      RUN,
      REACHED,
      attempt('a'),
      fixture('teardown', 'start'),
      fixture('teardown', 'error', 'teardown failed'),
      EXIT,
    ])

    expect(late).toMatchObject({
      strays: ['stopped error'],
      incomplete: null,
    })
    expect(phony).toMatchObject({ strays: ['idle error'], incomplete: null })
    expect(teardown).toMatchObject({
      incomplete: null,
      hookError: null,
      strays: [],
    })
  })

  it('reads the first load error, else the first uncaught error before Mocha made its runner, as the load error, reached or not', () => {
    let error: MochaTimedRecord = {
      message: 'SyntaxError: Unexpected token',
      file: '/p/a.test.js',
      kind: 'load-error',
      time: 105,
    }

    expect(build([START, error, EXIT], { code: 1 })).toMatchObject({
      loadError: 'SyntaxError: Unexpected token',
      incomplete: null,
      reached: false,
    })
    expect(
      build([START, REACHED, uncaught('none', true, 'early'), error, EXIT], {
        code: 1,
      }),
    ).toMatchObject({
      loadError: 'SyntaxError: Unexpected token',
      reached: true,
      strays: [],
    })
    expect(
      build(
        [
          START,
          uncaught('none', false, 'early'),
          uncaught('none', false, 'later'),
          EXIT,
        ],
        { code: 1 },
      ),
    ).toMatchObject({ loadError: 'early', incomplete: null })
  })

  it('reads no reach that came after a load error, or after the end record of the exit, as from a listener of the exit', () => {
    let error: MochaTimedRecord = {
      message: 'SyntaxError: Unexpected token',
      file: '/p/a.test.js',
      kind: 'load-error',
      time: 105,
    }

    expect(build([START, error, REACHED, EXIT], { code: 1 })).toMatchObject({
      loadError: 'SyntaxError: Unexpected token',
      reached: false,
    })
    expect(build([START, error, EXIT, REACHED], { code: 1 })).toMatchObject({
      reached: false,
    })
    expect(build([START, RUN, attempt('a'), EXIT, REACHED])).toBeNull()
    expect(
      build([START, RUN, REACHED, attempt('a', { reached: true }), EXIT]),
    ).toMatchObject({ incomplete: 'crash', reached: true })
  })

  it.each<[string, MochaTimedRecord[]]>([
    ['a failed before all hook', [START, RUN, hook('before all', false)]],
    [
      'a before all hook past its timeout',
      [START, RUN, hook('before all', false, true)],
    ],
    ['a failed after all hook', [START, RUN, hook('after all', false)]],
    ['a stray', [START, RUN, stray(false)]],
    [
      'an uncaught error while the runner waited to start',
      [START, uncaught('idle', false), RUN],
    ],
    [
      'an uncaught error after the run',
      [START, RUN, uncaught('stopped', false)],
    ],
    [
      'an uncaught error before Mocha made its runner',
      [START, uncaught('none', false), RUN],
    ],
  ])(
    'has no facts for %s before a later reach, unless a test or suite hook failed after the reach',
    (_, before) => {
      let records = [...before, REACHED]
      let passed = attempt('a', { reached: true })
      let flake = attempt('x', { message: 'flake', failed: true })

      expect(build([...records, passed, DONE], { code: 1 })).toBeNull()
      expect(
        build([...records, passed, stray(true, 'after'), DONE], {
          code: 1,
        }),
      ).toBeNull()
      expect(
        build([...before, flake, REACHED, passed, DONE], { code: 1 }),
      ).toBeNull()
      expect(build([...records, fail(true), DONE], { code: 1 })).toMatchObject({
        tests: [{ reached: true, failed: true }],
      })
      expect(
        build([...records, hook('after all', true), DONE], { code: 1 }),
      ).toMatchObject({ reached: true })
      expect(build([...before, attempt('a'), DONE], { code: 1 })).toMatchObject(
        { reached: false },
      )
    },
  )

  it.each<{
    fields: Partial<TestProcessOutcome<MochaTimedRecord>>
    incomplete: IsolatedFacts['incomplete']
    ending: MochaTimedRecord[]
    name: string
  }>([
    {
      name: 'a stop of the watchdog',
      incomplete: 'hang',
      fields: HUNG,
      ending: [],
    },
    {
      fields: { code: 1 },
      incomplete: 'crash',
      name: 'an exit',
      ending: [EXIT],
    },
  ])(
    'has no facts for $name before done after a suite hook failed before a later reach, and reads it as incomplete when the hook failed after the reach',
    ({ incomplete, fields, ending }) => {
      let passed = attempt('a', { reached: true })

      expect(
        build(
          [START, RUN, hook('before all', false), REACHED, passed, ...ending],
          fields,
        ),
      ).toBeNull()
      expect(
        build(
          [START, RUN, REACHED, hook('before all', true), passed, ...ending],
          fields,
        ),
      ).toMatchObject({ incomplete })
    },
  )

  it('leaves the failures outside tests that came before the reach out of the facts that a failure after the reach keeps, and keeps them all in a unit that never reached the mutant', () => {
    let failures = [
      START,
      uncaught('none', false, 'early'),
      RUN,
      hook('before all', false, true),
      stray(false, 'flake'),
    ]

    expect(
      build([...failures, REACHED, hook('after all', true), DONE], {
        code: 1,
      }),
    ).toMatchObject({
      hookError: 'after all failed',
      timedOut: false,
      loadError: null,
      reached: true,
      strays: [],
    })
    expect(build([...failures, DONE], { code: 1 })).toMatchObject({
      hookError: 'before all failed',
      loadError: 'early',
      strays: ['flake'],
      timedOut: true,
      reached: false,
    })
  })

  it('reads a timeout of any suite hook, and as the hook error the first hook that timed out, else the first failed suite hook, else the hook of --fail-zero', () => {
    let records = [START, RUN, REACHED]

    expect(
      build([...records, hook('before all', true), DONE], { code: 1 }),
    ).toMatchObject({ hookError: 'before all failed', timedOut: false })
    expect(
      build([...records, hook(null, true), DONE], { code: 1 }),
    ).toMatchObject({ hookError: 'no test failed', timedOut: false })
    expect(
      build([...records, hook(null, true), hook('after all', true), DONE], {
        code: 1,
      }),
    ).toMatchObject({ hookError: 'after all failed', timedOut: false })
    expect(
      build(
        [
          ...records,
          hook(null, true),
          hook('before all', true),
          hook('after all', true, true),
          DONE,
        ],
        { code: 1 },
      ),
    ).toMatchObject({ hookError: 'after all failed', timedOut: true })
    expect(
      build(
        [...records, hook('before all', true), hook('after all', true), DONE],
        { code: 1 },
      ),
    ).toMatchObject({ hookError: 'before all failed', timedOut: false })
    expect(
      build(
        [
          ...records,
          hook('before all', true, true),
          hook('after all', true, true),
          DONE,
        ],
        { code: 1 },
      ),
    ).toMatchObject({ hookError: 'before all failed', timedOut: true })
  })

  it("lists Mocha's failures for errors outside tests and the uncaught errors outside the run as strays, in record order", () => {
    let facts = build(
      [
        START,
        REACHED,
        uncaught('idle', true, 'one'),
        RUN,
        stray(true, 'two'),
        uncaught('running', true, 'charged'),
        uncaught('stopped', true, 'three'),
        DONE,
      ],
      { code: 7 },
    )

    expect(facts?.strays).toStrictEqual(['one', 'two', 'three'])
  })

  it('keeps the tries of tests that skipped themselves, one whose after each hook failed among them, leaves out those that Mocha skipped without beginning them, and reads no reach without a reached record', () => {
    let facts = build([
      START,
      RUN,
      attempt('a', { skipped: true }),
      attempt('b', {
        message: 'after each failed',
        skipped: true,
        failed: true,
      }),
      attempt('c', { started: false, skipped: true, duration: 0 }),
      attempt('d'),
      DONE,
    ])

    expect(
      facts?.tests.map(test => [
        test.test,
        test.skipped,
        test.reached,
        test.failed,
      ]),
    ).toStrictEqual([
      [id('a'), true, false, false],
      [id('b'), true, false, true],
      [id('d'), false, false, false],
    ])
    expect(facts?.reached).toBe(false)
  })

  it("counts the most site evaluations any record saw, the whole process's at the end", () => {
    expect(
      build([
        START,
        RUN,
        REACHED,
        attempt('a', { hits: 4 }),
        createMochaEnd({ reached: true, time: 300, total: 7, hits: 2 }),
      ])?.hits,
    ).toBe(7)
    expect(
      build(
        [
          START,
          RUN,
          REACHED,
          attempt('a', { hits: 4 }),
          { kind: 'crossed', time: 160, hits: 11 },
          createMochaEnd({ reached: true, time: 300, total: 12 }),
        ],
        { code: 1 },
      )?.hits,
    ).toBe(12)
    expect(
      build([START, RUN, REACHED, attempt('a', { hits: 4 })], { code: 1 })
        ?.hits,
    ).toBe(4)
    expect(
      build(
        [
          START,
          RUN,
          attempt('a', { hits: 4 }),
          { kind: 'reached', time: 160, hits: 6 },
        ],
        { code: 1 },
      )?.hits,
    ).toBe(6)
  })

  it("lasts from the start to Mocha's done, else to the last record with a time", () => {
    expect(build([START, RUN, REACHED, attempt('a'), DONE])?.duration).toBe(200)
    expect(
      build([START, RUN, REACHED, attempt('a'), EXIT], { code: 1 })?.duration,
    ).toBe(150)
    expect(
      build(
        [START, RUN, REACHED, attempt('a'), { file: '/p/b.js', kind: 'load' }],
        {
          code: 1,
        },
      )?.duration,
    ).toBe(50)
  })

  it('counts the start of a process of its own up to the start of the unit, and none for a spare or a start before the clock of the main process', () => {
    let records = [START, RUN, REACHED, attempt('a'), DONE]

    expect(build(records, { spawned: 40 })?.startup).toBe(60)
    expect(build(records, { spawned: 40 }, true)?.startup).toBe(0)
    expect(build(records, { spawned: 130 })?.startup).toBe(0)
  })
})
