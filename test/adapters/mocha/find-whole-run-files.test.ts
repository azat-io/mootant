import { afterEach, describe, expect, it, vi } from 'vitest'
import { rm } from 'node:fs/promises'
import path from 'node:path'

import type { TestProcessOutcome } from '../../../adapters/shared/types/test-process-outcome'
import type { MochaTimedRecord } from '../../../adapters/mocha/types/mocha-timed-record'
import type { MochaHandle } from '../../../adapters/mocha/types/mocha-handle'
import type { DryRunResult } from '../../../types/adapter/dry-run-result'
import type { MochaUnit } from '../../../adapters/mocha/types/mocha-unit'
import type { DryFile } from '../../../types/adapter/dry-file'
import type { DryTest } from '../../../types/adapter/dry-test'

import { createTestProcessOutcome } from '../../helpers/create-test-process-outcome'
import { findWholeRunFiles } from '../../../adapters/mocha/find-whole-run-files'
import { runTestProcess } from '../../../adapters/shared/run-test-process'
import { createMochaHandle } from '../../helpers/create-mocha-handle'
import { createMochaStart } from '../../helpers/create-mocha-start'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { createTryFacts } from '../../helpers/create-try-facts'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { createMochaEnd } from '../../helpers/create-mocha-end'

vi.mock(import('../../../adapters/shared/run-test-process'), () => ({
  runTestProcess: vi.fn(),
}))

/**
 * Tail of the sentence that stops the run, after two or more files.
 */
const TAIL =
  "fail when Mocha runs each file alone, as mootant does, but pass in the project's whole run. Either they need another test file, its root-level hooks or globals it installs: load what they need with --file in the mocha adapter's command, or make each file pass alone. Or they share a port, a path or global fixtures with files that run at the same time: set --concurrency 1."

/**
 * Tail of the sentence that stops the run, after its one file.
 */
const ALONE =
  "fails when Mocha runs it alone, as mootant does, but passes in the project's whole run. Either it needs another test file, or root-level hooks or globals that another file installs: load what it needs with --file in the mocha adapter's command, or make it pass alone. Or it shares a port, a path or global fixtures with files that run at the same time: set --concurrency 1."

/**
 * A test file of the fake project.
 */
const FIRST = '/p/a.test.js'

/**
 * Another test file of the fake project.
 */
const SECOND = '/p/b.test.js'

/**
 * A third test file of the fake project.
 */
const THIRD = '/p/c.test.js'

/**
 * Work directory of the current test.
 */
let directory = ''

/**
 * Looks for the files of a dry run that pass in the whole run, after a dry run
 * of those files without switched files, unless asked for one with them.
 *
 * @param handle - Live session.
 * @param result - What the dry run reported, its tests and files at least.
 * @param instrumented - Whether the dry run served switched files.
 * @returns Resolves when no file passes in the whole run.
 */
function find(
  handle: MochaHandle,
  result: Pick<DryRunResult, 'files' | 'tests'> & Partial<DryRunResult>,
  instrumented = false,
): Promise<void> {
  return findWholeRunFiles(handle, {
    request: {
      files: result.files.map(entry => ({ file: entry.file, project: '' })),
      timeouts: { file: 1000, test: 100 },
      repeat: false,
      instrumented,
      related: [],
    },
    result: { mismatched: [], outside: [], served: [], hung: [], ...result },
    plan: path.join(directory, 'plain', 'plan.json'),
  })
}

/**
 * Builds a test of a dry run with its one try, named `x` unless named else.
 *
 * @param file - Absolute path of its test file.
 * @param failed - Whether its try failed.
 * @param fields - Its full name, the count of the earlier tests of the file
 *   with that name, and whether its try skipped itself, where they differ.
 * @returns Test whose id comes from the file, the name and the count.
 */
function createTest(
  file: string,
  failed: boolean,
  fields: { occurrence?: number; skipped?: boolean; name?: string } = {},
): DryTest {
  let { skipped = false, occurrence = 0, name = 'x' } = fields
  let id = getTestId('/p', file, { occurrence, name })
  return {
    tries: [createTryFacts({ test: id, skipped, failed })],
    project: '',
    line: null,
    file,
    name,
    id,
  }
}

/**
 * Builds the records of a whole run that loaded the given files, ran the given
 * tries and ended at Mocha's `done`.
 *
 * @param files - Absolute paths of the files it loaded, in order.
 * @param tries - Its try records, in order.
 * @returns The records.
 */
function createWholeRun(
  files: string[],
  tries: MochaTimedRecord[],
): MochaTimedRecord[] {
  return [
    createMochaStart(),
    ...files.map((file): MochaTimedRecord => ({ kind: 'spec', time: 0, file })),
    { kind: 'run', time: 0 },
    ...tries,
    createMochaEnd(),
  ]
}

/**
 * Builds a test file of a dry run.
 *
 * @param file - Absolute path of the test file.
 * @param loadFailed - Whether it failed outside its tests.
 * @returns The test file.
 */
function createEntry(file: string, loadFailed = false): DryFile {
  return {
    concurrent: false,
    hookDuration: 0,
    loadDuration: 0,
    project: '',
    errors: [],
    covers: [],
    loadFailed,
    hits: 0,
    file,
  }
}

/**
 * Makes the whole run leave the given records.
 *
 * @param records - What the preload of the whole run wrote.
 * @param fields - How it ended, where that differs from a clean exit.
 */
function mockWholeRun(
  records: MochaTimedRecord[],
  fields: Partial<TestProcessOutcome<MochaTimedRecord>> = {},
): void {
  vi.mocked(runTestProcess).mockResolvedValue(
    createTestProcessOutcome(records, fields),
  )
}

/**
 * Creates a session handle whose inspect found three test files and a setup
 * file.
 *
 * @returns Handle whose test processes run in a fresh work directory.
 */
async function createHandle(): Promise<MochaHandle> {
  let handle = await createMochaHandle({
    files: [FIRST, SECOND, THIRD],
    switched: [],
  })
  directory = handle.context.workDirectory
  return handle
}

describe('findWholeRunFiles', () => {
  afterEach(async () => {
    vi.mocked(runTestProcess).mockReset()
    await rm(directory, { recursive: true, force: true })
  })

  it('runs the whole suite once in a process of every test file, and stops naming a file whose test failed in both runs and passes there', async () => {
    let handle = await createHandle()
    let failing = createTest(FIRST, true)
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST),
      tests: [failing],
    })
    mockWholeRun(
      createWholeRun(
        [SECOND, FIRST],
        [createMochaTry({ file: FIRST, name: 'x' })],
      ),
    )

    await expect(
      find(handle, { files: [createEntry(FIRST)], tests: [failing] }),
    ).rejects.toThrow(new Error(`a.test.js ${ALONE}`))
    let [options] = vi.mocked(runTestProcess).mock.calls[0]!

    expect(vi.mocked(runTestProcess).mock.calls).toHaveLength(1)
    expect(options.args).toStrictEqual(['/m/lib/cli/cli.js'])
    expect(options.deadline({ records: [], spawned: 0, last: 5 })).toBe(1005)
    expect(JSON.parse(options.env['MOOTANT_UNIT']!)).toStrictEqual({
      plan: path.join(directory, 'plain', 'plan.json'),
      out: path.join(directory, 'out', '0.jsonl'),
      mocha: '/m/lib/mocha.cjs',
      setup: ['/p/setup.js'],
      commonjs: false,
      hitLimit: null,
      mutant: null,
      mode: 'dry',
      bail: false,
      file: null,
      root: '/p',
      directory,
    } satisfies MochaUnit)
  })

  it.each<
    [
      string,
      {
        instrumented: [string, { tests: DryTest[]; entry: DryFile }][]
        tests: DryTest[]
        files: DryFile[]
      },
    ]
  >([
    [
      'a test that the instrumented run never ran, as its file failed outside its tests there',
      {
        instrumented: [[FIRST, { entry: createEntry(FIRST, true), tests: [] }]],
        tests: [createTest(FIRST, true)],
        files: [createEntry(FIRST)],
      },
    ],
    [
      'a file that failed outside its tests in both runs',
      {
        instrumented: [[FIRST, { entry: createEntry(FIRST, true), tests: [] }]],
        files: [createEntry(FIRST, true)],
        tests: [],
      },
    ],
    [
      'a file that failed outside its tests here, with a test that failed in the instrumented run',
      {
        instrumented: [
          [
            FIRST,
            { tests: [createTest(FIRST, true)], entry: createEntry(FIRST) },
          ],
        ],
        files: [createEntry(FIRST, true)],
        tests: [],
      },
    ],
  ])('runs the whole suite for %s', async (_, input) => {
    let handle = await createHandle()
    handle.state.instrumented = new Map(input.instrumented)
    mockWholeRun(
      createWholeRun([FIRST], [createMochaTry({ file: FIRST, name: 'x' })]),
    )

    await expect(
      find(handle, { files: input.files, tests: input.tests }),
    ).rejects.toThrow(new Error(`a.test.js ${ALONE}`))
    expect(vi.mocked(runTestProcess).mock.calls).toHaveLength(1)
  })

  it.each<
    [
      string,
      {
        instrumented: [string, { tests: DryTest[]; entry: DryFile }][]
        tests: DryTest[]
        files: DryFile[]
      },
    ]
  >([
    [
      'a test that passed in the instrumented run and fails only here',
      {
        instrumented: [
          [
            FIRST,
            { tests: [createTest(FIRST, false)], entry: createEntry(FIRST) },
          ],
        ],
        tests: [createTest(FIRST, true)],
        files: [createEntry(FIRST)],
      },
    ],
    [
      'a test that the instrumented run never ran in a file that did not fail there',
      {
        instrumented: [[FIRST, { entry: createEntry(FIRST), tests: [] }]],
        tests: [createTest(FIRST, true)],
        files: [createEntry(FIRST)],
      },
    ],
    [
      'a file that failed outside its tests only here',
      {
        instrumented: [
          [
            FIRST,
            { tests: [createTest(FIRST, false)], entry: createEntry(FIRST) },
          ],
        ],
        tests: [createTest(FIRST, false)],
        files: [createEntry(FIRST, true)],
      },
    ],
    [
      'a file that the instrumented run did not report',
      {
        files: [createEntry(FIRST, true)],
        tests: [createTest(FIRST, true)],
        instrumented: [],
      },
    ],
    [
      'a test that ran and passed in the instrumented run, though its file failed outside its tests there',
      {
        instrumented: [
          [
            FIRST,
            {
              tests: [createTest(FIRST, false)],
              entry: createEntry(FIRST, true),
            },
          ],
        ],
        tests: [createTest(FIRST, true)],
        files: [createEntry(FIRST)],
      },
    ],
    [
      "another file's failing test, beside a test of its own that passes here",
      {
        instrumented: [[FIRST, { entry: createEntry(FIRST, true), tests: [] }]],
        tests: [createTest(FIRST, false), createTest(SECOND, true)],
        files: [createEntry(FIRST), createEntry(SECOND)],
      },
    ],
  ])('runs no whole suite for %s', async (_, input) => {
    let handle = await createHandle()
    handle.state.instrumented = new Map(input.instrumented)

    await expect(
      find(handle, { files: input.files, tests: input.tests }),
    ).resolves.toBeUndefined()
    expect(runTestProcess).not.toHaveBeenCalled()
  })

  it.each<[string, { result: Partial<DryRunResult>; instrumented: boolean }]>([
    ['with switched files', { instrumented: true, result: {} }],
    [
      'that reported a hang, which the core stops on before failures',
      {
        result: { hung: [{ file: SECOND, test: null, name: null }] },
        instrumented: false,
      },
    ],
  ])('runs nothing after a dry run %s', async (_, input) => {
    let handle = await createHandle()
    let failing = createTest(FIRST, true)
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST),
      tests: [failing],
    })

    await expect(
      find(
        handle,
        { files: [createEntry(FIRST)], tests: [failing], ...input.result },
        input.instrumented,
      ),
    ).resolves.toBeUndefined()
    expect(runTestProcess).not.toHaveBeenCalled()
  })

  it.each<
    [
      string,
      {
        fields?: Partial<TestProcessOutcome<MochaTimedRecord>>
        records: MochaTimedRecord[]
        loadFailed?: boolean
        tests: DryTest[]
      },
    ]
  >([
    [
      'the whole run did not load it',
      {
        records: createWholeRun(
          [SECOND],
          [createMochaTry({ file: FIRST, name: 'x' })],
        ),
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'a test of its own run did not run there',
      {
        records: createWholeRun(
          [FIRST],
          [createMochaTry({ file: FIRST, name: 'x' })],
        ),
        tests: [
          createTest(FIRST, true),
          createTest(FIRST, false, { name: 'y' }),
        ],
      },
    ],
    [
      'a test failed there',
      {
        records: createWholeRun(
          [FIRST],
          [createMochaTry({ failed: true, file: FIRST, name: 'x' })],
        ),
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'a test was skipped there',
      {
        records: createWholeRun(
          [FIRST],
          [createMochaTry({ skipped: true, file: FIRST, name: 'x' })],
        ),
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'a test that skipped itself failed after that alone, as it does there',
      {
        records: createWholeRun(
          [FIRST],
          [
            createMochaTry({
              skipped: true,
              failed: true,
              file: FIRST,
              name: 'x',
            }),
          ],
        ),
        tests: [createTest(FIRST, true, { skipped: true })],
      },
    ],
    [
      'a test failed there after it passed',
      {
        records: createWholeRun(
          [FIRST],
          [
            createMochaTry({ file: FIRST, name: 'x' }),
            createMochaTry({ failed: true, file: FIRST, name: 'x' }),
          ],
        ),
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'only a test of the same name in another file passed there',
      {
        records: createWholeRun(
          [SECOND, FIRST],
          [
            createMochaTry({ file: SECOND, name: 'x' }),
            createMochaTry({
              occurrence: 1,
              failed: true,
              file: FIRST,
              name: 'x',
            }),
          ],
        ),
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'the second of two tests of one name failed there',
      {
        records: createWholeRun(
          [SECOND, FIRST],
          [
            createMochaTry({ file: SECOND, name: 'x' }),
            createMochaTry({ occurrence: 1, file: FIRST, name: 'x' }),
            createMochaTry({
              occurrence: 2,
              failed: true,
              file: FIRST,
              name: 'x',
            }),
          ],
        ),
        tests: [
          createTest(FIRST, false),
          createTest(FIRST, true, { occurrence: 1 }),
        ],
      },
    ],
    [
      'a test defined later passed there before its namesake failed',
      {
        records: createWholeRun(
          [SECOND, FIRST],
          [
            createMochaTry({ file: SECOND, name: 'x' }),
            createMochaTry({ occurrence: 2, file: FIRST, name: 'x' }),
            createMochaTry({
              occurrence: 1,
              failed: true,
              file: FIRST,
              name: 'x',
            }),
          ],
        ),
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      'it failed outside its tests alone and no test of its own passed there',
      {
        records: createWholeRun(
          [FIRST],
          [
            createMochaTry({ failed: true, file: FIRST, name: 'x' }),
            createMochaTry({ file: SECOND, name: 'y' }),
          ],
        ),
        loadFailed: true,
        tests: [],
      },
    ],
    [
      'it failed outside its tests alone and a suite hook failed there',
      {
        records: createWholeRun(
          [FIRST],
          [
            createMochaTry({ file: FIRST, name: 'x' }),
            {
              message: 'cleanup failed',
              type: 'after all',
              timedOut: false,
              reached: false,
              kind: 'hook',
              time: 0,
            },
          ],
        ),
        tests: [createTest(FIRST, false)],
        loadFailed: true,
      },
    ],
    [
      "it failed outside its tests alone and Mocha's made-up run failed there",
      {
        records: [
          createMochaStart(),
          { kind: 'spec', file: FIRST, time: 0 },
          {
            message: 'port taken',
            kind: 'uncaught',
            reached: false,
            state: 'idle',
            time: 0,
          },
          { kind: 'run', time: 0 },
          createMochaTry({ file: FIRST, name: 'x' }),
          createMochaEnd(),
        ],
        tests: [createTest(FIRST, false)],
        loadFailed: true,
      },
    ],
    [
      'it failed outside its tests alone and an error came there before Mocha made its runner',
      {
        records: [
          createMochaStart(),
          {
            message: 'port taken',
            kind: 'uncaught',
            reached: false,
            state: 'none',
            time: 0,
          },
          { kind: 'spec', file: FIRST, time: 0 },
          { kind: 'run', time: 0 },
          createMochaTry({ file: FIRST, name: 'x' }),
          createMochaEnd(),
        ],
        tests: [createTest(FIRST, false)],
        loadFailed: true,
      },
    ],
    [
      'the whole run hung',
      {
        records: createWholeRun(
          [FIRST],
          [createMochaTry({ file: FIRST, name: 'x' })],
        ).slice(0, -1),
        fields: { signal: 'SIGKILL', code: null, hung: true },
        tests: [createTest(FIRST, true)],
      },
    ],
    [
      "the whole run exited before Mocha's done",
      {
        records: [
          ...createWholeRun(
            [FIRST],
            [createMochaTry({ file: FIRST, name: 'x' })],
          ).slice(0, -1),
          createMochaEnd({ via: 'exit' }),
        ],
        tests: [createTest(FIRST, true)],
        fields: { code: 7 },
      },
    ],
  ])('lets the result stand when %s', async (_, input) => {
    let handle = await createHandle()
    let loadFailed = input.loadFailed ?? false
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST, loadFailed),
      tests: input.tests,
    })
    mockWholeRun(input.records, input.fields)

    await expect(
      find(handle, {
        files: [createEntry(FIRST, loadFailed)],
        tests: input.tests,
      }),
    ).resolves.toBeUndefined()
    expect(vi.mocked(runTestProcess).mock.calls).toHaveLength(1)
  })

  it('stops for a file that failed outside its tests alone once a test of its own passed there, beside errors of the run and after it, and for tests of one name matched by count', async () => {
    let handle = await createHandle()
    let twice = [
      createTest(SECOND, false),
      createTest(SECOND, true, { occurrence: 1 }),
    ]
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST, true),
      tests: [],
    })
    handle.state.instrumented.set(SECOND, {
      entry: createEntry(SECOND),
      tests: twice,
    })
    mockWholeRun(
      createWholeRun(
        [FIRST, SECOND],
        [
          createMochaTry({ failed: true, file: FIRST, name: 'x' }),
          {
            message: 'charged to a test',
            state: 'running',
            kind: 'uncaught',
            reached: false,
            time: 0,
          },
          createMochaTry({ occurrence: 1, file: SECOND, name: 'x' }),
          createMochaTry({ file: FIRST, name: 'y' }),
          createMochaTry({ occurrence: 2, file: SECOND, name: 'x' }),
          {
            message: 'after the end',
            state: 'stopped',
            kind: 'uncaught',
            reached: false,
            time: 0,
          },
        ],
      ),
    )

    await expect(
      find(handle, {
        files: [createEntry(FIRST, true), createEntry(SECOND)],
        tests: twice,
      }),
    ).rejects.toThrow(new Error(`a.test.js and b.test.js ${TAIL}`))
  })

  it('counts the skipped tests of a name there, as a run of the file alone counts them', async () => {
    let handle = await createHandle()
    let failing = createTest(FIRST, true, { occurrence: 1 })
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST),
      tests: [failing],
    })
    mockWholeRun(
      createWholeRun(
        [SECOND, FIRST],
        [
          createMochaTry({ file: SECOND, name: 'x' }),
          createMochaTry({
            occurrence: 1,
            skipped: true,
            file: FIRST,
            name: 'x',
          }),
          createMochaTry({ occurrence: 2, file: FIRST, name: 'x' }),
        ],
      ),
    )

    await expect(
      find(handle, { files: [createEntry(FIRST)], tests: [failing] }),
    ).rejects.toThrow(new Error(`a.test.js ${ALONE}`))
  })

  it('asks the whole run nothing of a test that skipped itself alone without failing, and skips itself there too', async () => {
    let handle = await createHandle()
    let failing = createTest(FIRST, true)
    let tests = [
      failing,
      createTest(FIRST, false, { skipped: true, name: 'y' }),
    ]
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST),
      tests: [failing],
    })
    mockWholeRun(
      createWholeRun(
        [SECOND, FIRST],
        [
          createMochaTry({ file: FIRST, name: 'x' }),
          createMochaTry({ skipped: true, file: FIRST, name: 'y' }),
        ],
      ),
    )

    await expect(
      find(handle, { files: [createEntry(FIRST)], tests }),
    ).rejects.toThrow(new Error(`a.test.js ${ALONE}`))
  })

  it('names the files that pass there as a sorted list, and only those that failed for real', async () => {
    let handle = await createHandle()
    let files = [THIRD, SECOND, FIRST, '/p/d.test.js', '/p/e.test.js']
    for (let file of files.slice(0, 4)) {
      handle.state.instrumented.set(file, {
        tests: [createTest(file, true)],
        entry: createEntry(file),
      })
    }
    handle.state.instrumented.set('/p/e.test.js', {
      tests: [createTest('/p/e.test.js', false)],
      entry: createEntry('/p/e.test.js'),
    })
    mockWholeRun(
      createWholeRun(
        files,
        files.map((file, occurrence) =>
          createMochaTry({
            failed: file === '/p/d.test.js',
            occurrence,
            name: 'x',
            file,
          }),
        ),
      ),
    )

    await expect(
      find(handle, {
        tests: files.map(file => createTest(file, true)),
        files: files.map(file => createEntry(file)),
      }),
    ).rejects.toThrow(new Error(`a.test.js, b.test.js and c.test.js ${TAIL}`))
  })

  it.each<[string, string[], string]>([
    ['one file in the singular', [FIRST], `a.test.js ${ALONE}`],
    [
      'two files in the plural',
      [SECOND, FIRST],
      `a.test.js and b.test.js ${TAIL}`,
    ],
  ])('words the stop for %s', async (_, files, message) => {
    let handle = await createHandle()
    let tests = files.map(file => createTest(file, true))
    for (let test of tests) {
      handle.state.instrumented.set(test.file, {
        entry: createEntry(test.file),
        tests: [test],
      })
    }
    mockWholeRun(
      createWholeRun(
        files,
        files.map((file, occurrence) =>
          createMochaTry({ occurrence, name: 'x', file }),
        ),
      ),
    )

    await expect(
      find(handle, { files: files.map(file => createEntry(file)), tests }),
    ).rejects.toThrow(new Error(message))
  })

  it('starts no whole run once the run is interrupted', async () => {
    let handle = await createHandle()
    let signal = AbortSignal.abort()
    let failing = createTest(FIRST, true)
    handle.context.signal = signal
    handle.state.instrumented.set(FIRST, {
      entry: createEntry(FIRST),
      tests: [failing],
    })

    await expect(
      find(handle, { files: [createEntry(FIRST)], tests: [failing] }),
    ).rejects.toBe(signal.reason)
    expect(runTestProcess).not.toHaveBeenCalled()
  })
})
