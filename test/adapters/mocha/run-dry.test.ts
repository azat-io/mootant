import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import type { TestProcessOutcome } from '../../../adapters/shared/types/test-process-outcome'
import type { MochaTimedRecord } from '../../../adapters/mocha/types/mocha-timed-record'
import type { MochaHandle } from '../../../adapters/mocha/types/mocha-handle'
import type { DryRunRequest } from '../../../types/adapter/dry-run-request'
import type { MochaUnit } from '../../../adapters/mocha/types/mocha-unit'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { runTestProcess } from '../../../adapters/shared/run-test-process'
import { createMochaHandle } from '../../helpers/create-mocha-handle'
import { createMochaStart } from '../../helpers/create-mocha-start'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { createMochaEnd } from '../../helpers/create-mocha-end'
import { runDry } from '../../../adapters/mocha/run-dry'

vi.mock(import('../../../adapters/shared/run-test-process'), () => ({
  runTestProcess: vi.fn(),
}))

/**
 * Tail of the budget sentence of a hung test process.
 */
const ADVICE =
  'not counting a this.timeout() inside their bodies; if they need longer, set a larger this.timeout() in their describe, or raise --timeout where no describe sets one'

/**
 * Work directory of the current test.
 */
let directory = ''

/**
 * Makes test processes leave the given records by test file, after printing
 * what is given in the chunks given.
 *
 * @param byFile - Records, how the process ended and its output, by test file.
 */
function mockRuns(
  byFile: Record<
    string,
    [
      MochaTimedRecord[],
      Partial<TestProcessOutcome<MochaTimedRecord>>?,
      string[]?,
    ]
  >,
): void {
  vi.mocked(runTestProcess).mockImplementation(options => {
    let [records, fields = {}, output = []] = byFile[options.args.at(-1)!]!
    for (let text of output) {
      options.onOutput!(text)
    }
    return Promise.resolve(createTestProcessOutcome(records, fields))
  })
}

/**
 * Creates a session handle whose inspect found two test files and a setup file,
 * and that switches `/p/src/a.js`.
 *
 * @returns Handle whose test files run in a fresh work directory.
 */
async function createHandle(): Promise<MochaHandle> {
  let handle = await createMochaHandle({
    switched: [{ file: '/p/src/a.js', switched: 's', original: 'o' }],
    files: ['/p/b.test.js', '/p/a.test.js'],
  })
  directory = handle.context.workDirectory
  return handle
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
 * Reads the units the test processes got, in the order they started.
 *
 * @returns What each test process got, in the order they started.
 */
function readUnits(): MochaUnit[] {
  return vi
    .mocked(runTestProcess)
    .mock.calls.map(
      ([options]) => JSON.parse(options.env['MOOTANT_UNIT']!) as MochaUnit,
    )
}

describe('runDry', () => {
  afterEach(async () => {
    vi.mocked(runTestProcess).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it('runs every test file first, reports those that load related files, and keeps what they did', async () => {
    let handle = await createHandle()
    let output: [string, string | null][] = []
    let onUnitEnd = vi.fn<() => void>()
    handle.context.onOutput = (text, file) => {
      output.push([text, file])
    }
    handle.context.onUnitEnd = onUnitEnd
    mockRuns({
      '/p/a.test.js': [
        [
          createMochaStart(),
          { file: '/p/src/a.js', kind: 'load' },
          { file: '/p/src/a.js', kind: 'served' },
          { file: '/p/src/c.js', kind: 'mismatched' },
          { file: '/p/a.test.js', kind: 'spec', time: 0 },
          { kind: 'run', time: 0 },
          createMochaTry({ name: 'a' }),
          createMochaEnd({ required: ['/p/src/a.js'] }),
        ],
        {},
        ['out', 'put'],
      ],
      '/p/b.test.js': [
        [
          createMochaStart(),
          { file: '/p/b.test.js', kind: 'spec', time: 0 },
          createMochaEnd(),
        ],
      ],
    })

    let result = await runDry(handle, createRequest())

    expect(result.files.map(file => file.file)).toStrictEqual(['/p/a.test.js'])
    expect(result.files[0]!.dependencies).toContain('/p/src/a.js')
    expect(result.files[0]!.dependencies).toContain('/p/a.test.js')
    expect(result.tests.map(test => test.id)).toStrictEqual([
      getTestId('/p', '/p/a.test.js', { occurrence: 0, name: 'a' }),
    ])
    expect(result).toMatchObject({
      mismatched: ['/p/src/c.js'],
      served: ['/p/src/a.js'],
      unserved: [],
      outside: [],
      hung: [],
    })
    expect(handle.state.modules).toStrictEqual(
      new Map([
        ['/p/a.test.js', new Set(['/p/src/a.js'])],
        ['/p/b.test.js', new Set()],
      ]),
    )
    expect(handle.state.instrumented).toStrictEqual(
      new Map([
        ['/p/a.test.js', { entry: result.files[0], tests: result.tests }],
      ]),
    )
    expect(handle.state.plan).toBe(
      path.join(directory, 'switched', 'plan.json'),
    )
    expect(JSON.parse(readFileSync(handle.state.plan!, 'utf8'))).toStrictEqual({
      '/p/src/a.js': path.join(directory, 'switched', '0.json'),
    })
    expect(readUnits()).toStrictEqual(
      ['/p/b.test.js', '/p/a.test.js'].map((file, index) => ({
        out: path.join(directory, 'out', `${index}.jsonl`),
        mocha: '/m/lib/mocha.cjs',
        plan: handle.state.plan,
        setup: ['/p/setup.js'],
        commonjs: false,
        hitLimit: null,
        mutant: null,
        mode: 'dry',
        bail: false,
        root: '/p',
        directory,
        file,
      })),
    )
    let [options] = vi.mocked(runTestProcess).mock.calls[1]!

    expect(options.args).toStrictEqual(['/m/lib/cli/cli.js', '/p/a.test.js'])
    expect(options.deadline({ records: [], spawned: 0, last: 5 })).toBe(1005)
    expect(output).toStrictEqual([
      ['out', '/p/a.test.js'],
      ['put', '/p/a.test.js'],
    ])
    expect(onUnitEnd.mock.calls).toStrictEqual([[], []])
  })

  it('reports the files that failed outside their tests before they loaded a related file, as they may have loaded one later', async () => {
    let handle = await createHandle()
    mockRuns({
      '/p/a.test.js': [
        [
          createMochaStart(),
          {
            message: 'Error: data',
            file: '/p/a.test.js',
            kind: 'load-error',
            time: 0,
          },
          createMochaEnd({ via: 'exit' }),
        ],
      ],
      '/p/b.test.js': [
        [createMochaStart()],
        { code: 1 },
        ['TypeError [ERR_HOOK]: no source\n'],
      ],
    })

    let result = await runDry(handle, createRequest())

    expect(
      result.files.map(entry => [entry.file, entry.loadFailed, entry.errors]),
    ).toStrictEqual([
      ['/p/a.test.js', true, ['Error: data']],
      ['/p/b.test.js', true, ['TypeError [ERR_HOOK]: no source']],
    ])
    expect([...handle.state.instrumented.keys()]).toStrictEqual([
      '/p/b.test.js',
      '/p/a.test.js',
    ])
  })

  it('runs later only the files whose modules include a related file, and reports a hung one with the time it had', async () => {
    let handle = await createHandle()
    handle.state.modules.set('/p/a.test.js', new Set(['/p/src/a.js']))
    handle.state.modules.set('/p/b.test.js', new Set(['/p/src/b.js']))
    handle.inspect.files.push('/p/c.test.js')
    mockRuns({
      '/p/a.test.js': [
        [
          createMochaStart(),
          { file: '/p/src/a.js', kind: 'load' },
          createMochaEnd(),
        ],
      ],
      '/p/c.test.js': [
        [createMochaStart()],
        { signal: 'SIGKILL', code: null, hung: true },
      ],
    })

    let result = await runDry(handle, createRequest())

    expect(readUnits().map(unit => unit.file)).toStrictEqual([
      '/p/a.test.js',
      '/p/c.test.js',
    ])
    expect(result.files.map(file => file.file)).toStrictEqual([
      '/p/a.test.js',
      '/p/c.test.js',
    ])
    expect(result.files[1]!.dependencies).toBeNull()
    expect(result.hung).toStrictEqual([
      {
        budget: `1 s plus the Mocha timeout of each suite hook as it started, ${ADVICE}`,
        file: '/p/c.test.js',
        name: null,
        test: null,
      },
    ])
  })

  it("leaves the files of mootant's preload out of the dependencies, and adds the tsconfig files when the test processes load tsx", async () => {
    let handle = await createHandle()
    mockRuns({
      '/p/a.test.js': [
        [
          createMochaStart(),
          { file: '/w/preload/hooks.js', kind: 'load' },
          { file: '/p/src/a.js', kind: 'load' },
          createMochaEnd(),
        ],
      ],
    })
    let request = createRequest({
      files: [{ file: '/p/a.test.js', project: '' }],
    })

    let [plain] = (await runDry(handle, request)).files
    handle.tsx = true
    let [compiled] = (await runDry(handle, request)).files

    expect(plain!.dependencies).not.toContain('/w/preload/hooks.js')
    expect(plain!.dependencies).not.toContain('/p/src/tsconfig.json')
    expect(compiled!.dependencies).toContain('/p/src/tsconfig.json')
  })

  it('names the time a hung test had', async () => {
    let handle = await createHandle()
    mockRuns({
      '/p/a.test.js': [
        [
          createMochaStart(),
          { kind: 'run', time: 0 },
          {
            occurrence: 0,
            kind: 'open',
            file: null,
            timeout: 0,
            name: 'a',
            time: 0,
          },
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
        budget: `0.1 s plus the Mocha timeout of the test and of each of its hooks as they started, ${ADVICE}`,
        test: getTestId('/p', '/p/a.test.js', { occurrence: 0, name: 'a' }),
        file: '/p/a.test.js',
        name: 'a',
      },
    ])
  })

  it("names only this.timeout() as a way to give a hung test file more once --inspect turned Mocha's timeouts off", async () => {
    let handle = await createHandle()
    handle.inspect.timeouts = false
    mockRuns({
      '/p/a.test.js': [
        [createMochaStart()],
        { signal: 'SIGKILL', code: null, hung: true },
      ],
    })

    let result = await runDry(
      handle,
      createRequest({ files: [{ file: '/p/a.test.js', project: '' }] }),
    )

    expect(result.hung.map(found => found.budget)).toStrictEqual([
      "1 s plus the Mocha timeout of each suite hook as it started, not counting a this.timeout() inside their bodies; if they need longer, set a larger this.timeout() in their describe, since --inspect turns Mocha's timeouts off",
    ])
  })

  it('reports switched files that require() of an ES module loaded past module hooks that run in a thread of their own', async () => {
    let handle = await createHandle()
    handle.context.files = [
      ...handle.context.files,
      { file: '/p/src/b.mjs', switched: 's', original: 'o' },
      { file: '/p/src/c.mjs', switched: 's', original: 'o' },
      { file: '/p/src/d.mjs', switched: 's', original: 'o' },
    ]
    let required = ['/p/src/a.js', '/p/src/b.mjs', '/p/src/c.mjs', '/p/x.js']
    mockRuns({
      '/p/a.test.js': [
        [
          createMochaStart({ hooks: 'async' }),
          { file: '/p/src/a.js', kind: 'served' },
          { file: '/p/src/c.mjs', kind: 'mismatched' },
          createMochaEnd({ required }),
        ],
      ],
      '/p/b.test.js': [
        [
          createMochaStart(),
          createMochaEnd({ required: ['/p/src/a.js', '/p/src/d.mjs'] }),
        ],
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

  it('keeps an error for each message of a global teardown that failed in the unit of a reported file, naming the first such file', async () => {
    let handle = await createHandle()
    let units: [string, string, 'teardown' | 'setup', string][] = [
      ['/p/b.test.js', '/p/src/a.js', 'teardown', 'Error: closed'],
      ['/p/a.test.js', '/p/src/a.js', 'teardown', 'Error: closed'],
      ['/p/c.test.js', '/p/src/a.js', 'setup', 'Error: taken'],
      ['/p/d.test.js', '/p/src/a.js', 'teardown', 'Error: busy'],
      ['/p/e.test.js', '/p/src/e.js', 'teardown', 'Error: lost'],
    ]
    handle.inspect.files.push('/p/c.test.js', '/p/d.test.js', '/p/e.test.js')
    mockRuns(
      Object.fromEntries(
        units.map(([file, module, type, message]) => [
          file,
          [
            [
              createMochaStart(),
              { kind: 'load', file: module },
              { kind: 'fixture', phase: 'start', message: null, time: 0, type },
              { kind: 'fixture', phase: 'error', time: 0, message, type },
              createMochaEnd({ via: 'exit' }),
            ],
          ],
        ]),
      ),
    )

    await runDry(handle, createRequest())

    expect(handle.state.teardownErrors).toStrictEqual(
      new Map(
        [
          ['b.test.js', 'Error: closed'],
          ['d.test.js', 'Error: busy'],
        ].map(([file, message]) => [
          message,
          {
            message: `Mocha's global teardown failed in the run of ${file}: ${message}`,
            code: 'teardown-failed',
            severity: 'error',
            column: null,
            file: null,
            line: null,
          },
        ]),
      ),
    )
  })

  it('runs selected files as given, without switching when asked, and lists files and tests by file', async () => {
    let handle = await createHandle()
    mockRuns({
      '/p/b.test.js': [
        [createMochaStart(), createMochaTry({ name: 'b' }), createMochaEnd()],
      ],
      '/p/a.test.js': [
        [createMochaStart(), createMochaTry({ name: 'a' }), createMochaEnd()],
      ],
    })

    let result = await runDry(
      handle,
      createRequest({
        files: [
          { file: '/p/b.test.js', project: '' },
          { file: '/p/a.test.js', project: '' },
        ],
        instrumented: false,
        related: [],
      }),
    )

    expect(result.files.map(file => file.file)).toStrictEqual([
      '/p/a.test.js',
      '/p/b.test.js',
    ])
    expect(result.tests.map(test => test.name)).toStrictEqual(['a', 'b'])
    let { plan } = readUnits()[0]!

    expect(plan).toBe(path.join(directory, 'plain', 'plan.json'))
    expect(JSON.parse(readFileSync(plan, 'utf8'))).toStrictEqual({})
    expect(handle.state.plan).toBeNull()
    expect(handle.state.instrumented).toStrictEqual(new Map())
  })

  it("reads Mocha's message of an exit before its run from the end of what the unit printed, without onOutput too", async () => {
    let handle = await createHandle()
    let ended: MochaTimedRecord[] = [
      createMochaStart(),
      createMochaEnd({ via: 'exit' }),
    ]
    mockRuns({
      '/p/b.test.js': [
        ended,
        { code: 1 },
        ['ERROR: lost\n', 'last\n'.repeat(20_000)],
      ],
      '/p/a.test.js': [ended, { code: 1 }, ['✖ ERR', 'OR: Error: missing\n']],
    })

    let result = await runDry(
      handle,
      createRequest({
        files: [
          { file: '/p/a.test.js', project: '' },
          { file: '/p/b.test.js', project: '' },
        ],
      }),
    )

    expect(result.files.map(file => [file.file, file.errors])).toStrictEqual([
      ['/p/a.test.js', ['Error: missing']],
      ['/p/b.test.js', ['last']],
    ])
  })

  it('runs units of one test file at once only when units run in parallel', async () => {
    let handle = await createHandle()
    let running = 0
    let most = 0
    vi.mocked(runTestProcess).mockImplementation(async () => {
      running += 1
      most = Math.max(most, running)
      await Promise.resolve()
      running -= 1
      return createTestProcessOutcome([createMochaStart(), createMochaEnd()])
    })
    let request = createRequest({
      files: [
        { file: '/p/a.test.js', project: '' },
        { file: '/p/a.test.js', project: '' },
      ],
    })

    await expect(runDry(handle, request)).resolves.toMatchObject({
      files: [{ file: '/p/a.test.js' }, { file: '/p/a.test.js' }],
    })
    expect(most).toBe(1)

    handle.context.parallelUnits = true
    most = 0
    await runDry(handle, request)

    expect(most).toBe(2)
  })

  it('stops the run when a test process ended before mootant set up its module hooks, and starts no test file after it', async () => {
    let handle = await createHandle()
    let started = [createMochaStart(), createMochaEnd()]
    handle.workers = 1
    mockRuns({
      '/p/b.test.js': [[], { code: 1 }],
      '/p/a.test.js': [started],
    })

    await expect(runDry(handle, createRequest())).rejects.toThrow(
      'The test process of b.test.js exited with code 1 before mootant set up its module hooks.',
    )
    expect(readUnits().map(unit => unit.file)).toStrictEqual(['/p/b.test.js'])

    mockRuns({ '/p/a.test.js': [[], { signal: 'SIGTERM', code: null }] })

    await expect(
      runDry(
        handle,
        createRequest({ files: [{ file: '/p/a.test.js', project: '' }] }),
      ),
    ).rejects.toThrow(
      'The test process of a.test.js was stopped by SIGTERM before mootant set up its module hooks.',
    )

    mockRuns({
      '/p/b.test.js': [[], { signal: 'SIGKILL', code: null, hung: true }],
      '/p/a.test.js': [started],
    })

    await expect(runDry(handle, createRequest())).rejects.toThrow(
      'The test process of b.test.js ran past its time limit of 1 s and was stopped before mootant set up its module hooks.',
    )
  })

  it('runs the whole suite after a plain run whose files fail as they did with switched files, and stops when they pass there', async () => {
    let handle = await createHandle()
    let files = [{ file: '/p/a.test.js', project: '' }]
    mockRuns({
      '/m/lib/cli/cli.js': [
        [
          createMochaStart(),
          { file: '/p/a.test.js', kind: 'spec', time: 0 },
          createMochaTry({ file: '/p/a.test.js', name: 'a' }),
          createMochaEnd(),
        ],
      ],
      '/p/a.test.js': [
        [
          createMochaStart(),
          createMochaTry({ failed: true, name: 'a' }),
          createMochaEnd(),
        ],
      ],
    })
    await runDry(handle, createRequest({ files }))

    await expect(
      runDry(handle, createRequest({ instrumented: false, files })),
    ).rejects.toThrow(
      "a.test.js fails when Mocha runs it alone, as mootant does, but passes in the project's whole run.",
    )
    expect(readUnits().map(unit => unit.file)).toStrictEqual([
      '/p/a.test.js',
      '/p/a.test.js',
      null,
    ])
  })

  it('rejects repeated tries', async () => {
    let handle = await createHandle()

    await expect(
      runDry(handle, createRequest({ repeat: true })),
    ).rejects.toThrow(
      'The mocha adapter runs each test once; it cannot try tests twice in a row.',
    )
    expect(runTestProcess).not.toHaveBeenCalled()
  })
})
