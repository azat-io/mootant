import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import type { TestProcessOutcome } from '../../../adapters/shared/types/test-process-outcome'
import type { MochaTimedRecord } from '../../../adapters/mocha/types/mocha-timed-record'
import type { MochaHandle } from '../../../adapters/mocha/types/mocha-handle'
import type { MochaUnit } from '../../../adapters/mocha/types/mocha-unit'
import type { IsolatedUnit } from '../../../types/adapter/isolated-plan'
import type { UnitEnd } from '../../../types/adapter/unit-end'

import { createSpareProcesses } from '../../../adapters/shared/create-spare-processes'
import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { runTestProcess } from '../../../adapters/shared/run-test-process'
import { createMochaHandle } from '../../helpers/create-mocha-handle'
import { createMochaStart } from '../../helpers/create-mocha-start'
import { runIsolated } from '../../../adapters/mocha/run-isolated'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { createMochaEnd } from '../../helpers/create-mocha-end'
import { END_GRACE } from '../../../adapters/mocha/end-grace'

vi.mock(import('../../../adapters/shared/run-test-process'), () => ({
  runTestProcess: vi.fn(),
}))

vi.mock(
  import('../../../adapters/shared/create-spare-processes'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createSpareProcesses: vi.fn(actual.createSpareProcesses) }
  },
)

/**
 * Start record of a unit, at time 100.
 */
const START = createMochaStart({ time: 100 })

/**
 * Records of a unit that reached its mutant and passed its test.
 */
const PASSED: MochaTimedRecord[] = [
  START,
  { kind: 'run', time: 110 },
  { kind: 'reached', time: 120, hits: 1 },
  createMochaTry({ reached: true, covers: null, time: 150, name: 'a' }),
  createMochaEnd({ reached: true, covers: null, time: 300 }),
]

/**
 * Work directory of the current test.
 */
let directory = ''

/**
 * Makes test processes leave the given records by the mutant of their unit,
 * after printing what is given in the chunks given; a process started at time
 * 40 ends with 0 unless told otherwise.
 *
 * @param byMutant - Records, how the process ended and its output, by mutant.
 */
function mockRuns(
  byMutant: Record<
    string,
    [
      MochaTimedRecord[],
      Partial<TestProcessOutcome<MochaTimedRecord>>?,
      string[]?,
    ]
  >,
): void {
  vi.mocked(runTestProcess).mockImplementation(options => {
    let unit = JSON.parse(options.env['MOOTANT_UNIT']!) as MochaUnit
    let [records, fields = {}, output = []] = byMutant[unit.mutant!]!
    for (let text of output) {
      options.onOutput!(text)
    }
    return Promise.resolve(
      createTestProcessOutcome(records, { spawned: 40, ...fields }),
    )
  })
}

/**
 * Creates a session handle whose inspect found two test files and a setup file,
 * and that switches `/p/src/a.js`.
 *
 * @returns Handle whose test processes run in a fresh work directory.
 */
async function createHandle(): Promise<MochaHandle> {
  let handle = await createMochaHandle({
    switched: [{ file: '/p/src/a.js', switched: 's', original: 'o' }],
    files: ['/p/a.test.js', '/p/b.test.js'],
  })
  directory = handle.context.workDirectory
  return handle
}

/**
 * Makes the units of a plan, each with a hit limit of 10 and a timeout of 500
 * ms.
 *
 * @param entries - Mutant and test file of each unit.
 * @returns Units of the plan, in the order given.
 */
function createUnits(entries: [string, string][]): IsolatedUnit[] {
  return entries.map(([mutant, file]) => ({
    limits: { hitLimit: 10, timeout: 500 },
    project: '',
    mutant,
    file,
  }))
}

/**
 * Reads the units the test processes got, in the order they started.
 *
 * @returns What each test process got.
 */
function readUnits(): MochaUnit[] {
  return vi
    .mocked(runTestProcess)
    .mock.calls.map(
      ([options]) => JSON.parse(options.env['MOOTANT_UNIT']!) as MochaUnit,
    )
}

describe('runIsolated', () => {
  afterEach(async () => {
    vi.mocked(createSpareProcesses).mockReset()
    vi.mocked(runTestProcess).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it('runs every unit with its mutant, hit limit and own bail, and reports the facts and inputs of the units that have facts', async () => {
    let handle = await createHandle()
    let output: [string, string | null][] = []
    let onUnitEnd = vi.fn<(end?: UnitEnd) => void>()
    handle.context.onOutput = (text, file) => {
      output.push([text, file])
    }
    handle.context.onUnitEnd = onUnitEnd
    handle.tsx = true
    mockRuns({
      m1: [
        [
          START,
          { file: '/p/src/a.js', kind: 'load' },
          { file: '/w/preload/hooks.js', kind: 'load' },
          { kind: 'reached', time: 120, hits: 1 },
          createMochaTry({
            message: 'expected 1 to equal 2',
            reached: true,
            failed: true,
            covers: null,
            name: 'a',
          }),
          createMochaEnd({
            files: ['/p/data.json'],
            environment: ['A'],
            reached: true,
            covers: null,
            time: 300,
          }),
        ],
        { code: 1 },
        ['out', 'put'],
      ],
      m2: [[START, { file: '/p/src/a.js', kind: 'mismatched' }, ...PASSED]],
      m3: [[START, { kind: 'reached', time: 120, hits: 1 }], { code: 1 }],
    })

    let result = await runIsolated(handle, {
      units: createUnits([
        ['m1', '/p/a.test.js'],
        ['m2', '/p/b.test.js'],
        ['m3', '/p/a.test.js'],
      ]),
    })

    expect(
      result.units.map(facts => [facts.unit, facts.incomplete, facts.inputs]),
    ).toStrictEqual([
      [
        0,
        null,
        {
          dependencies: expect.arrayContaining([
            '/p/a.test.js',
            '/p/data.json',
            '/p/src/a.js',
            '/p/tsconfig.json',
          ]) as string[],
          environment: ['A'],
        },
      ],
      [2, 'crash', null],
    ])
    expect(result.units[0]!.inputs!.dependencies).not.toContain(
      '/w/preload/hooks.js',
    )
    expect(result.units[0]!.tests).toMatchObject([
      { message: 'expected 1 to equal 2', mutant: 'm1', failed: true },
    ])
    expect(
      onUnitEnd.mock.calls
        .map(([end]) => end!)
        .toSorted((left, right) => left.unit - right.unit),
    ).toStrictEqual([
      { facts: result.units[0], unit: 0 },
      { unit: 1 },
      { facts: result.units[1], unit: 2 },
    ])
    expect(handle.state.plan).toBe(
      path.join(directory, 'switched', 'plan.json'),
    )
    expect(JSON.parse(readFileSync(handle.state.plan!, 'utf8'))).toStrictEqual({
      '/p/src/a.js': path.join(directory, 'switched', '0.json'),
    })
    expect(
      readUnits().map(({ out, ...unit }) => [path.dirname(out), unit]),
    ).toStrictEqual(
      [
        ['m1', '/p/a.test.js'],
        ['m2', '/p/b.test.js'],
        ['m3', '/p/a.test.js'],
      ].map(([mutant, file]) => [
        path.join(directory, 'out'),
        {
          mocha: '/m/lib/mocha.cjs',
          plan: handle.state.plan,
          setup: ['/p/setup.js'],
          mode: 'isolated',
          commonjs: false,
          hitLimit: 10,
          root: '/p',
          bail: true,
          directory,
          mutant,
          file,
        },
      ]),
    )
    expect(vi.mocked(runTestProcess).mock.calls[0]![0].args).toStrictEqual([
      '/m/lib/cli/cli.js',
      '/p/a.test.js',
    ])
    expect(output).toStrictEqual([
      ['out', '/p/a.test.js'],
      ['put', '/p/a.test.js'],
    ])

    vi.mocked(runTestProcess).mockClear()
    handle.state.plan = '/earlier/plan.json'
    await runIsolated(handle, { units: createUnits([['m1', '/p/a.test.js']]) })

    expect(readUnits()[0]!.plan).toBe('/earlier/plan.json')
  })

  it('reports the facts of a unit whose @babel/register compiled in a worker thread without what it read', async () => {
    let handle = await createHandle()
    mockRuns({
      m1: [
        [
          ...PASSED.slice(0, -1),
          createMochaEnd({
            environment: ['___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___'],
            reached: true,
            covers: null,
            time: 300,
          }),
        ],
      ],
    })

    let result = await runIsolated(handle, {
      units: createUnits([['m1', '/p/a.test.js']]),
    })

    expect(
      result.units.map(facts => [facts.unit, facts.reached, facts.inputs]),
    ).toStrictEqual([[0, true, null]])
  })

  it("stops a unit past its timeout from its start record, else with ten seconds more from the process's start, and once done wrote its end, after the grace", async () => {
    let handle = await createHandle()
    mockRuns({ m1: [PASSED] })

    await runIsolated(handle, { units: createUnits([['m1', '/p/a.test.js']]) })

    let [{ deadline }] = vi.mocked(runTestProcess).mock.calls[0]!
    let watch = { spawned: 5, last: 5 }

    expect(deadline({ ...watch, records: [] })).toBe(10_505)
    expect(deadline({ ...watch, records: [START] })).toBe(600)
    expect(
      deadline({
        records: [START, createMochaEnd({ via: 'exit', time: 300 })],
        ...watch,
      }),
    ).toBe(600)
    expect(
      deadline({ ...watch, records: [START, createMochaEnd({ time: 300 })] }),
    ).toBe(300 + END_GRACE)
  })

  it('runs units of one test file at once only with parallel units', async () => {
    let handle = await createHandle()
    /**
     * Runs two units of one test file and counts how many ran at once.
     *
     * @param parallelUnits - Whether the context allows parallel units.
     * @returns Most units that ran at the same time.
     */
    async function countOverlap(parallelUnits: boolean): Promise<number> {
      let running = 0
      let most = 0
      vi.mocked(runTestProcess).mockImplementation(async () => {
        running += 1
        most = Math.max(most, running)
        await new Promise(resolve => {
          setTimeout(resolve, 20)
        })
        running -= 1
        return createTestProcessOutcome(PASSED)
      })
      handle.context.parallelUnits = parallelUnits
      let result = await runIsolated(handle, {
        units: createUnits([
          ['m1', '/p/a.test.js'],
          ['m2', '/p/a.test.js'],
        ]),
      })

      expect(result.units.map(facts => facts.unit)).toStrictEqual([0, 1])

      return most
    }

    await expect(countOverlap(false)).resolves.toBe(1)
    await expect(countOverlap(true)).resolves.toBe(2)
  })

  it('runs units in spares, starts a process of its own for the next unit and the next of the file after one that lingered and where a spare ended before the unit, runs no unit twice whose own process never started it, and stops the spares left, also after an error', async () => {
    let handle = await createHandle()
    handle.workers = 1
    handle.spares = 2
    let spare = { pid: 5 } as never
    let spares = {
      take: vi.fn((index: number, fresh: boolean) =>
        !fresh && index > 2 ? spare : null,
      ),
      stop: vi.fn(),
    }
    vi.mocked(createSpareProcesses).mockReturnValue(spares)
    vi.mocked(runTestProcess).mockImplementation(options => {
      let unit = JSON.parse(options.env['MOOTANT_UNIT']!) as MochaUnit
      if (unit.mutant === 'm5') {
        return Promise.reject(new Error('broken'))
      }
      if (options.spare === undefined) {
        return Promise.resolve(
          createTestProcessOutcome(unit.mutant === 'm2' ? [] : PASSED, {
            lingering: unit.mutant === 'm1',
            spawned: 40,
          }),
        )
      }
      return Promise.resolve(
        createTestProcessOutcome(unit.mutant === 'm4' ? [] : PASSED, {
          spawned: 40,
        }),
      )
    })
    let units = createUnits([
      ['m1', '/p/a.test.js'],
      ['m2', '/p/b.test.js'],
      ['m3', '/p/a.test.js'],
      ['m4', '/p/a.test.js'],
      ['m6', '/p/c.test.js'],
    ])

    let result = await runIsolated(handle, { units })

    expect(vi.mocked(createSpareProcesses)).toHaveBeenCalledWith(handle, [
      { file: '/p/a.test.js', key: '/p/a.test.js' },
      { file: '/p/b.test.js', key: '/p/b.test.js' },
      { file: '/p/a.test.js', key: '/p/a.test.js' },
      { file: '/p/a.test.js', key: '/p/a.test.js' },
      { file: '/p/c.test.js', key: '/p/c.test.js' },
    ])
    expect(spares.take.mock.calls).toStrictEqual([
      [0, false],
      [1, true],
      [2, true],
      [3, false],
      [4, false],
    ])
    expect(
      vi
        .mocked(runTestProcess)
        .mock.calls.map(([options], index) => [
          readUnits()[index]!.mutant,
          options.spare,
        ]),
    ).toStrictEqual([
      ['m1', undefined],
      ['m2', undefined],
      ['m3', undefined],
      ['m4', spare],
      ['m4', undefined],
      ['m6', spare],
    ])
    expect(
      result.units.map(facts => [facts.unit, facts.startup]),
    ).toStrictEqual([
      [0, 60],
      [2, 60],
      [3, 60],
      [4, 0],
    ])
    expect(spares.stop).toHaveBeenCalledExactlyOnceWith()

    handle.context.parallelUnits = true

    await expect(
      runIsolated(handle, {
        units: [...createUnits([['m5', '/p/a.test.js']]), ...units],
      }),
    ).rejects.toThrow('broken')
    expect(vi.mocked(createSpareProcesses).mock.calls[1]![1]).toStrictEqual([
      { file: '/p/a.test.js', key: '0' },
      { file: '/p/a.test.js', key: '1' },
      { file: '/p/b.test.js', key: '2' },
      { file: '/p/a.test.js', key: '3' },
      { file: '/p/a.test.js', key: '4' },
      { file: '/p/c.test.js', key: '5' },
    ])
    expect(spares.stop).toHaveBeenCalledTimes(2)
  })
})
