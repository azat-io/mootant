import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { TestProcessOutcome } from '../../../adapters/shared/types/test-process-outcome'
import type { NodeTestHandle } from '../../../adapters/node-test/types/node-test-handle'
import type { NodeTestRecord } from '../../../adapters/node-test/types/node-test-record'
import type { DryRunRequest } from '../../../types/adapter/dry-run-request'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { createNodeTestEnd } from '../../helpers/create-node-test-end'
import { createNodeTestTry } from '../../helpers/create-node-test-try'
import { runTestFile } from '../../../adapters/shared/run-test-file'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { runDry } from '../../../adapters/node-test/run-dry'

vi.mock(import('../../../adapters/shared/run-test-file'), () => ({
  runTestFile: vi.fn(),
}))

/**
 * Work directory of the current test.
 */
let directory = ''

/**
 * Creates a session handle with two test files.
 *
 * @returns Handle whose test files run in a fresh work directory.
 */
async function createHandle(): Promise<NodeTestHandle> {
  directory = await mkdtemp(path.join(tmpdir(), 'mootant-dry-'))
  return {
    context: {
      files: [{ file: '/p/src/a.js', switched: 's', original: 'o' }],
      workDirectory: directory,
      concurrency: null,
      root: '/p',
    },
    state: {
      expected: new Map(),
      modules: new Map(),
      todo: new Map(),
      plan: null,
      count: 0,
    },
    files: ['/p/b.test.js', '/p/a.test.js'],
    preload: '/m/preload/preload.js',
    checkTypeScript: () => null,
    groups: new Set(),
    commonjs: false,
    testTimeout: 0,
    node: 'node',
    pipe: false,
    workers: 2,
    tsx: false,
    spares: 0,
    args: [],
    env: {},
  }
}

/**
 * Makes test processes leave the given records by test file.
 *
 * @param byFile - Records and exit code by test file.
 */
function mockRuns(
  byFile: Record<
    string,
    [NodeTestRecord[], Partial<TestProcessOutcome<NodeTestRecord>>?]
  >,
): void {
  vi.mocked(runTestFile).mockImplementation((_handle, input) => {
    let [records, fields = {}] = byFile[input.file!]!
    return Promise.resolve(createTestProcessOutcome(records, fields))
  })
}

/**
 * Builds a dry-run request.
 *
 * @param fields - Fields that differ.
 * @returns Request of a dry run with switched files.
 */
function createRequest(fields: Partial<DryRunRequest> = {}): DryRunRequest {
  return {
    timeouts: { file: 1000, test: 100 },
    related: ['/p/src/a.js'],
    instrumented: true,
    repeat: false,
    files: null,
    ...fields,
  }
}

/**
 * Builds the start record of a test process.
 *
 * @param hooks - Which module hooks switch modules.
 * @returns Start record.
 */
function createStart(hooks: 'async' | 'sync'): NodeTestRecord {
  return { node: 'v20.19.0', kind: 'start', time: 0, pid: 1, hooks }
}

describe('runDry', () => {
  afterEach(async () => {
    vi.mocked(runTestFile).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it('runs every test file first and reports those that load related files', async () => {
    let handle = await createHandle()
    let onUnitEnd = vi.fn<() => void>()
    handle.context.onUnitEnd = onUnitEnd
    mockRuns({
      '/p/a.test.js': [
        [
          createStart('sync'),
          { file: '/p/src/a.js', kind: 'load' },
          { file: '/p/src/a.js', kind: 'served' },
          { file: '/p/src/c.js', kind: 'mismatched' },
          createNodeTestTry({ failed: true, name: 'todo', seq: 1 }),
          createNodeTestTry({ name: 'a', seq: 0 }),
          createNodeTestEnd(),
        ],
      ],
      '/p/b.test.js': [
        [
          createStart('sync'),
          createNodeTestTry({ failed: true, name: 'b', seq: 0 }),
          createNodeTestEnd(),
        ],
        { code: 1 },
      ],
    })

    let result = await runDry(handle, createRequest())

    expect(
      result.files.map(file => [file.file, file.loadFailed]),
    ).toStrictEqual([['/p/a.test.js', false]])
    expect(result.files[0]!.dependencies).toContain('/p/src/a.js')
    expect(result.files[0]!.dependencies).toContain('/p/a.test.js.snapshot')
    expect(result.tests.map(test => test.name)).toStrictEqual(['a', 'todo'])
    expect(result).toMatchObject({
      mismatched: ['/p/src/c.js'],
      served: ['/p/src/a.js'],
      outside: [],
      hung: [],
    })
    expect(handle.state.expected.get('/p/a.test.js')).toStrictEqual([
      { occurrence: 0, name: 'todo' },
    ])
    expect(handle.state.modules.get('/p/b.test.js')).toStrictEqual(new Set())
    let [[, input]] = vi.mocked(runTestFile).mock.calls as [
      [unknown, Parameters<typeof runTestFile>[1]],
    ]
    expect(input).toMatchObject({
      hitLimit: null,
      expected: [],
      mutant: null,
      mode: 'dry',
      bail: false,
    })
    expect(input.plan).toBe(handle.state.plan)
    expect(JSON.parse(readFileSync(input.plan, 'utf8'))).toStrictEqual({
      '/p/src/a.js': path.join(directory, 'switched', '0.json'),
    })
    expect(input.deadline({ records: [], spawned: 0, last: 5 })).toBe(1005)
    expect(onUnitEnd.mock.calls).toStrictEqual([[], []])
  })

  it('reports the files that failed to load before they loaded a related file, as they may have loaded one later', async () => {
    let handle = await createHandle()
    mockRuns({
      '/p/a.test.js': [
        [
          createStart('sync'),
          {
            message: "Cannot find module './data.json'",
            kind: 'error',
            load: true,
            tries: [],
            hits: 0,
          },
          createNodeTestEnd({ code: 1 }),
        ],
        { code: 1 },
      ],
      '/p/b.test.js': [[createStart('sync')], { code: 1 }],
    })

    let result = await runDry(handle, createRequest())

    expect(
      result.files.map(file => [file.file, file.loadFailed, file.errors]),
    ).toStrictEqual([
      ['/p/a.test.js', true, ["Cannot find module './data.json'"]],
      [
        '/p/b.test.js',
        true,
        ['The test process exited with code 1 before the test file ended.'],
      ],
    ])
  })

  it('reports what a test file read after the end record of its process, as by the exit listeners of the project, with what it read before', async () => {
    let handle = await createHandle()
    mockRuns({
      '/p/a.test.js': [
        [
          createStart('sync'),
          { file: '/p/src/a.js', kind: 'load' },
          createNodeTestEnd({ files: ['/p/a.json'], environment: ['A'] }),
          {
            environment: ['LATE'],
            kind: 'late',
            covers: [],
            files: [],
            hits: 0,
          },
          {
            files: ['/p/late.json'],
            environment: [],
            kind: 'late',
            covers: [],
            hits: 0,
          },
        ],
      ],
      '/p/b.test.js': [[createStart('sync'), createNodeTestEnd()]],
    })

    let result = await runDry(handle, createRequest())

    expect(
      result.files.map(file => [file.file, file.environment, file.loadFailed]),
    ).toStrictEqual([['/p/a.test.js', ['A', 'LATE'], false]])
    expect(result.files[0]!.dependencies).toStrictEqual(
      expect.arrayContaining(['/p/a.json', '/p/late.json']),
    )
  })

  it('runs later only the files whose modules include a related file', async () => {
    let handle = await createHandle()
    handle.state.modules.set('/p/a.test.js', new Set(['/p/src/a.js']))
    handle.state.modules.set('/p/b.test.js', new Set(['/p/src/b.js']))
    handle.files.push('/p/c.test.js')
    mockRuns({
      '/p/a.test.js': [
        [
          createStart('sync'),
          { file: '/p/src/a.js', kind: 'load' },
          createNodeTestEnd(),
        ],
      ],
      '/p/c.test.js': [
        [createStart('sync')],
        { signal: 'SIGKILL', code: null, hung: true },
      ],
    })

    let result = await runDry(handle, createRequest())

    expect(
      vi.mocked(runTestFile).mock.calls.map(call => call[1].file),
    ).toStrictEqual(['/p/a.test.js', '/p/c.test.js'])
    expect(result.files.map(file => file.file)).toStrictEqual([
      '/p/a.test.js',
      '/p/c.test.js',
    ])
    expect(result.hung).toStrictEqual([
      {
        budget:
          '1 s, not counting the timeout option of tests, suites and hooks; if they need longer, set --test-timeout in a node --test or tsx --test command or in nodeTestAdapter({ execArgv }), or --timeout in a borp command',
        file: '/p/c.test.js',
        name: null,
        test: null,
      },
    ])
    expect(result.files[1]!.dependencies).toBeNull()
  })

  it('names the time a hung test had with the --test-timeout of the project', async () => {
    let handle = await createHandle()
    handle.testTimeout = 2000
    mockRuns({
      '/p/a.test.js': [
        [
          createStart('sync'),
          { occurrence: 0, kind: 'open', name: 'a', seq: 0 },
        ],
        { signal: 'SIGKILL', code: null, hung: true },
      ],
    })

    let result = await runDry(
      handle,
      createRequest({ files: [{ file: '/p/a.test.js', project: '' }] }),
    )

    expect(result.hung).toStrictEqual([
      {
        budget:
          '0.1 s plus the --test-timeout of 2 s, not counting the timeout option of tests, suites and hooks; if they need longer, raise --test-timeout in a node --test or tsx --test command or in nodeTestAdapter({ execArgv }), or --timeout in a borp command',
        test: getTestId('/p', '/p/a.test.js', { occurrence: 0, name: 'a' }),
        file: '/p/a.test.js',
        name: 'a',
      },
    ])
  })

  it('reports switched files that require() of an ES module loaded', async () => {
    let handle = await createHandle()
    handle.context.files = [
      ...handle.context.files,
      { file: '/p/src/b.mjs', switched: 's', original: 'o' },
      { file: '/p/src/c.mjs', switched: 's', original: 'o' },
    ]
    let required = ['/p/src/a.js', '/p/src/b.mjs', '/p/src/c.mjs', '/p/x.js']
    mockRuns({
      '/p/a.test.js': [
        [
          createStart('async'),
          { file: '/p/src/a.js', kind: 'served' },
          { file: '/p/src/c.mjs', kind: 'mismatched' },
          createNodeTestEnd({ required }),
        ],
      ],
      '/p/b.test.js': [
        [createStart('sync'), createNodeTestEnd({ required: ['/p/src/a.js'] })],
      ],
    })

    let result = await runDry(handle, createRequest())

    expect(result.unserved).toStrictEqual([
      {
        reason:
          'a test loads it through require() of an ES module, which Node before 22.15 runs past module hooks; use Node 22.15 or later',
        file: '/p/src/b.mjs',
      },
    ])
  })

  it('runs selected files as given, without switching when asked', async () => {
    let handle = await createHandle()
    mockRuns({ '/p/b.test.js': [[createStart('sync'), createNodeTestEnd()]] })

    let result = await runDry(
      handle,
      createRequest({
        files: [{ file: '/p/b.test.js', project: '' }],
        instrumented: false,
      }),
    )

    expect(result.files.map(file => file.file)).toStrictEqual(['/p/b.test.js'])
    let [[, { plan }]] = vi.mocked(runTestFile).mock.calls as [
      [unknown, Parameters<typeof runTestFile>[1]],
    ]
    expect(JSON.parse(readFileSync(plan, 'utf8'))).toStrictEqual({})
    expect(handle.state.plan).toBeNull()
  })

  it('stops the run when a test process ended before mootant set up its module hooks, and starts no test file after it', async () => {
    let handle = await createHandle()
    let started: NodeTestRecord[] = [createStart('sync'), createNodeTestEnd()]
    handle.workers = 1
    mockRuns({
      '/p/b.test.js': [[], { code: 1 }],
      '/p/a.test.js': [started],
    })

    await expect(runDry(handle, createRequest())).rejects.toThrow(
      'The test process of b.test.js exited with code 1 before mootant set up its module hooks.',
    )
    expect(
      vi.mocked(runTestFile).mock.calls.map(call => call[1].file),
    ).toStrictEqual(['/p/b.test.js'])

    mockRuns({ '/p/a.test.js': [[], { signal: 'SIGTERM', code: null }] })

    await expect(
      runDry(
        handle,
        createRequest({ files: [{ file: '/p/a.test.js', project: '' }] }),
      ),
    ).rejects.toThrow(
      'The test process of a.test.js was stopped by SIGTERM before mootant set up its module hooks.',
    )

    handle.testTimeout = 2000
    mockRuns({
      '/p/b.test.js': [[], { signal: 'SIGKILL', code: null, hung: true }],
      '/p/a.test.js': [started],
    })

    await expect(runDry(handle, createRequest())).rejects.toThrow(
      'The test process of b.test.js ran past its time limit of 3 s and was stopped before mootant set up its module hooks.',
    )
  })

  it('rejects switched files mootant cannot switch', async () => {
    let handle = await createHandle()
    let checked: (readonly string[])[] = []
    handle.checkTypeScript = files => {
      checked.push(files)
      return 'No.'
    }

    await expect(runDry(handle, createRequest())).rejects.toThrow('No.')
    expect(checked).toStrictEqual([['/p/src/a.js']])
    expect(runTestFile).not.toHaveBeenCalled()
  })

  it('rejects repeated tries', async () => {
    let handle = await createHandle()

    await expect(
      runDry(handle, createRequest({ repeat: true })),
    ).rejects.toThrow(
      'The node-test adapter runs each test once; it cannot try tests twice in a row.',
    )
  })
})
