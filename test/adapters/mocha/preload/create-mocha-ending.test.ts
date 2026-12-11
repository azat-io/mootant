import type { Mock } from 'vitest'

import { writeFile, realpath, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { InputTracking } from '../../../../adapters/shared/types/input-tracking'
import type { MochaRecord } from '../../../../adapters/mocha/types/mocha-record'
import type { MutantRuntime } from '../../../../types/adapter/mutant-runtime'

import { createMochaEnding } from '../../../../adapters/mocha/preload/create-mocha-ending'
import { createTestRuntime } from '../../../helpers/create-test-runtime'

/**
 * Node's `require` of the test, whose cache the end record lists.
 */
let require = createRequire(import.meta.url)

/**
 * Temporary directories of the current test.
 */
let directories: string[] = []

/**
 * Creates the records of a unit that writes to an array.
 *
 * @param runtime - Mutant runtime of the unit.
 * @param covers - Set of the sites evaluated outside tries, or null.
 * @returns The ending, the records it wrote, and the mock that returns what the
 *   code read and goes on tracking its inputs.
 */
function create(
  runtime: MutantRuntime,
  covers: Set<string> | null,
): {
  ending: ReturnType<typeof createMochaEnding>
  follow: Mock<InputTracking['follow']>
  records: MochaRecord[]
} {
  let records: MochaRecord[] = []
  let follow = vi.fn<InputTracking['follow']>(() => ({
    files: ['/p/fixture.json'],
    environment: ['HOME'],
    modified: [],
  }))
  let ending = createMochaEnding({
    write: record => {
      records.push(record)
    },
    inputs: { follow },
    runtime,
    covers,
  })
  return { records, ending, follow }
}

/**
 * Gives the receiver the ending passed to the tracking of inputs at the end.
 *
 * @param follow - Mock that returns what the code read.
 * @returns The receiver of what is read for the first time after the end.
 */
function getReceiver(
  follow: Mock<InputTracking['follow']>,
): Parameters<InputTracking['follow']>[0] {
  return follow.mock.calls[0]![0]
}

describe('createMochaEnding', () => {
  afterEach(async () => {
    await Promise.all(
      directories.map(directory =>
        rm(directory, { recursive: true, force: true }),
      ),
    )
    directories = []
  })

  it('writes an uncaught error with the state of the runner, none before it', () => {
    let runtime = createTestRuntime()
    let { records, ending } = create(runtime, null)
    ending.uncaught(new Error('listen EADDRINUSE: :::3000\n    at a.js:1'))
    ending.runner = { state: 'idle' }
    runtime.reached = true
    ending.uncaught('thrown text')
    ending.runner.state = 'stopped'
    ending.uncaught(new Error('late'))

    expect(records).toStrictEqual([
      {
        message: 'listen EADDRINUSE: :::3000',
        kind: 'uncaught',
        reached: false,
        state: 'none',
      },
      {
        message: 'thrown text',
        kind: 'uncaught',
        reached: true,
        state: 'idle',
      },
      { kind: 'uncaught', state: 'stopped', message: 'late', reached: true },
    ])
  })

  it('writes the end once, with what the code read and loaded and the sites outside tries', async () => {
    let directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-ending-')),
    )
    directories.push(directory)
    let file = path.join(directory, 'loaded.cjs')
    await writeFile(file, 'module.exports = 1\n')
    require(file)
    let runtime = createTestRuntime({ reached: true, hits: 7 })
    let { records, ending, follow } = create(runtime, new Set(['b', 'B', 'a']))
    ending.tried = 5
    ending.end('done')
    ending.end('exit')
    Reflect.deleteProperty(require.cache, file)

    expect(follow).toHaveBeenCalledExactlyOnceWith(expect.any(Function))
    expect(records).toStrictEqual([
      {
        required: expect.arrayContaining([file]) as unknown,
        files: ['/p/fixture.json'],
        covers: ['B', 'a', 'b'],
        environment: ['HOME'],
        reached: true,
        modified: [],
        kind: 'end',
        via: 'done',
        total: 7,
        hits: 2,
      },
    ])
  })

  it('counts the sites and evaluations of a try still open at the exit with those outside tries', () => {
    let runtime = createTestRuntime({ hits: 6 })
    let { records, ending } = create(runtime, new Set(['c', 'a']))
    ending.tried = 2
    ending.trying = new Set(['c', 'b'])
    ending.end('exit')

    expect(records).toStrictEqual([
      expect.objectContaining({
        covers: ['a', 'b', 'c'],
        kind: 'end',
        via: 'exit',
        total: 6,
        hits: 4,
      }),
    ])
  })

  it('writes a late record for each variable and file read for the first time after the end, without covers or count in an isolated unit', () => {
    let runtime = createTestRuntime({ hits: 3 })
    let { records, ending, follow } = create(runtime, null)
    ending.end('done')
    let receive = getReceiver(follow)
    receive({ environment: ['LATE'], files: [] })
    runtime.hits += 2
    receive({ files: ['/p/late.json'], environment: [] })

    expect(runtime.coverage).toBeNull()
    expect(records.slice(1)).toStrictEqual([
      { environment: ['LATE'], kind: 'late', covers: [], files: [], hits: 0 },
      {
        files: ['/p/late.json'],
        environment: [],
        kind: 'late',
        covers: [],
        hits: 0,
      },
    ])
  })

  it('in a dry unit, writes a late record for each site first evaluated after the end and the late evaluations at each power of two', () => {
    let runtime = createTestRuntime({ hits: 2 })
    let { records, ending, follow } = create(runtime, new Set(['a']))
    ending.end('done')
    let coverage = runtime.coverage!
    for (let id of ['a', 'b', 'a', 'c']) {
      coverage.add(id)
    }
    getReceiver(follow)({ environment: ['LATE'], files: [] })
    for (let id of ['d', 'b', 'b', 'b']) {
      coverage.add(id)
    }

    expect(records.slice(1)).toStrictEqual(
      [
        { covers: [], hits: 1 },
        { covers: ['b'], hits: 2 },
        { covers: ['c'], hits: 4 },
        { environment: ['LATE'], covers: [], hits: 4 },
        { covers: ['d'], hits: 5 },
        { covers: [], hits: 8 },
      ].map(fields => ({
        environment: [],
        kind: 'late',
        files: [],
        ...fields,
      })),
    )
  })

  it('writes the end at the exit, without coverage in an isolated unit', () => {
    let runtime = createTestRuntime({ hits: 3 })
    let { records, ending } = create(runtime, null)
    ending.end('exit')

    expect(records).toStrictEqual([
      expect.objectContaining({
        reached: false,
        covers: null,
        kind: 'end',
        via: 'exit',
        total: 3,
        hits: 3,
      }),
    ])
  })
})
