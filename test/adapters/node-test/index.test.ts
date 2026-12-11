import {
  writeFile,
  realpath,
  readFile,
  readdir,
  mkdtemp,
  mkdir,
  cp,
  rm,
} from 'node:fs/promises'
import {
  beforeAll,
  afterEach,
  describe,
  afterAll,
  expect,
  it,
  vi,
} from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type * as SpareProcesses from '../../../adapters/shared/create-spare-processes'
import type { AdapterSession } from '../../../types/adapter/adapter-session'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { RunInputs } from '../../../types/adapter/run-inputs'
import type { RunResult } from '../../../types/run/run-result'
import type { RunEvent } from '../../../types/run/run-event'

import { startNodeTestSession } from '../../../adapters/node-test/start-node-test-session'
import { createSpareProcesses } from '../../../adapters/shared/create-spare-processes'
import { readPreforkSwitch } from '../../../adapters/shared/read-prefork-switch'
import { getDrySnapshotPath } from '../../../core/cache/get-dry-snapshot-path'
import { createWorkDirectory } from '../../../core/run/create-work-directory'
import { meetsBabelEngines } from '../../helpers/meets-babel-engines'
import { nodeTestAdapter } from '../../../adapters/node-test/index'
import { classifyVerdict } from '../../helpers/classify-verdict'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { shortenDryRuns } from '../../helpers/shorten-dry-runs'
import { describeMutant } from '../../helpers/describe-mutant'
import { runReference } from '../../helpers/run-reference'
import { buildPreload } from '../../helpers/build-preload'
import { listMutants } from '../../../core/list-mutants'
import { runMutants } from '../../../core/run-mutants'
import { version } from '../../../package.json'

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/shared/read-prefork-switch'), () => ({
  readPreforkSwitch: vi.fn(() => true),
}))

vi.mock(
  import('../../../adapters/shared/create-spare-processes'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createSpareProcesses: vi.fn(actual.createSpareProcesses) }
  },
)

vi.mock(import('../../../adapters/node-test/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

vi.mock(
  import('../../../adapters/node-test/start-node-test-session'),
  async importOriginal => {
    let actual = await importOriginal()
    return { startNodeTestSession: vi.fn(actual.startNodeTestSession) }
  },
)

/**
 * Root of the fixture projects.
 */
let fixtures = path.resolve(import.meta.dirname, '../../fixtures/node-test')

/**
 * Node binary of the test processes: `MOOTANT_TEST_NODE` when set, such as an
 * older Node in CI, else the one running the tests.
 */
let node = process.env['MOOTANT_TEST_NODE'] ?? process.execPath

/**
 * Version of that Node binary.
 */
let nodeVersion = execFileSync(node, ['-p', 'process.versions.node'], {
  encoding: 'utf8',
}).trim()

/**
 * Major and minor version of that Node binary.
 */
let [major = 0, minor = 0] = nodeVersion.split('.').map(Number)

/**
 * Whether `@babel/register` 8 runs on that Node binary.
 */
let babel = meetsBabelEngines(nodeVersion)

/**
 * Whether the test processes can turn the compile cache on (Node 22.8 and
 * later).
 */
let compileCache =
  execFileSync(
    node,
    ['-p', "typeof require('node:module').enableCompileCache"],
    { encoding: 'utf8' },
  ).trim() === 'function'

/**
 * Verdict of one mutant in mootant's run and by hand.
 */
interface Row {
  /**
   * Verdict of the mutant applied by hand.
   */
  reference: string

  /**
   * Verdict of mootant's run, reduced by `classifyVerdict`.
   */
  verdict: string

  /**
   * File, mutator and replacement of the mutant.
   */
  mutant: string
}

/**
 * Runs the mutants of a fixture project with mootant and by hand, where each
 * source file `src/<name>.<ext>` is reached only by `test/<name>.test.<ext>`.
 *
 * @param root - Root of the fixture project.
 * @param options - How both runs start.
 * @param options.command - Test command of mootant's run.
 * @param options.args - Arguments of `node` in the reference, before the test
 *   file.
 * @param options.extension - Extension of the test files.
 * @param options.fast - Whether mootant's run asks for fast mode.
 * @param options.env - Variables of the test processes of mootant's run.
 * @returns Mootant's run, its progress events, whether the untouched copy
 *   passed, and a row per mutant.
 */
async function runBothWays(
  root: string,
  options: {
    env?: Record<string, string>
    extension: string
    command?: string
    fast?: boolean
    args: string[]
  },
): Promise<{
  result: Awaited<ReturnType<typeof runMutants>>
  events: RunEvent[]
  original: boolean
  rows: Row[]
}> {
  let events: RunEvent[] = []
  let result = await runMutants({
    builtIns: createBuiltIns(
      'node-test',
      nodeTestAdapter({ command: options.command, env: options.env, node }),
    ),
    onProgress: event => {
      events.push(event)
    },
    fast: options.fast,
    paths: ['src'],
    concurrency: 2,
    cache: false,
    cwd: root,
  })
  let reference = await runReference(
    root,
    result.results.map(entry => entry.mutant),
    {
      testFiles: file => [
        `test/${path.basename(file, path.extname(file))}.test${options.extension}`,
      ],
      args: options.args,
      timeout: 4000,
      node,
    },
  )
  return {
    rows: result.results.map(entry => ({
      reference: reference.verdicts.get(entry.mutant.id)!,
      verdict: classifyVerdict(entry),
      mutant: describeMutant(entry),
    })),
    original: reference.original,
    result,
    events,
  }
}

/**
 * Writes `limits-pkg` into the `node_modules` of a project, as an install,
 * `patch-package` or a hand edit leaves it: an ES module package whose entry
 * gives what `limits.js`, which it imports itself, holds.
 *
 * @param root - Root of the project.
 * @param age - Age from which the package counts a person as an adult.
 */
async function writeLimitsPackage(root: string, age: number): Promise<void> {
  let directory = path.join(root, 'node_modules/limits-pkg')
  await mkdir(directory, { recursive: true })
  await writeFile(
    path.join(directory, 'package.json'),
    JSON.stringify({ name: 'limits-pkg', main: 'index.js', type: 'module' }),
  )
  await writeFile(
    path.join(directory, 'index.js'),
    "export { default } from './limits.js'\n",
  )
  await writeFile(
    path.join(directory, 'limits.js'),
    `export default { age: ${age} }\n`,
  )
  /**
   * Files modified in the millisecond a run starts count as changed during it.
   */
  await setTimeout(5)
}

/**
 * Lists the cause, status and test path of the mutants with the given
 * descriptions.
 *
 * @param results - Verdicts of a run.
 * @param mutants - Descriptions by `describeMutant`.
 * @returns Description, status, cause and why the mutant ran isolated, per
 *   verdict in run order.
 */
function pick(results: MutantResult[], mutants: string[]): string[] {
  return results
    .filter(result => mutants.includes(describeMutant(result)))
    .map(result =>
      [
        describeMutant(result),
        result.status,
        result.cause ?? '-',
        result.isolatedBecause ?? '-',
      ].join(' | '),
    )
}

/**
 * Runs the mutants of a project with Node Test and the cache, unless it is off.
 *
 * @param root - Root of the project.
 * @param cache - Whether the run uses the cache.
 * @returns Result of the run.
 */
function runCached(root: string, cache: boolean): Promise<RunResult> {
  return runMutants({
    builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
    paths: ['src'],
    concurrency: 1,
    cwd: root,
    cache,
  })
}

/**
 * Lists the replacement, the status and whether the verdict came from the cache
 * of every mutant of a run.
 *
 * @param result - Result of a run.
 * @returns One row per mutant, in run order.
 */
function listVerdicts(result: RunResult): [string, string, boolean][] {
  return result.results.map(entry => [
    entry.mutant.replacement,
    entry.status,
    entry.cached,
  ])
}

describe('nodeTestAdapter', () => {
  afterEach(() => {
    vi.mocked(startNodeTestSession).mockReset()
  })

  it('creates the node-test adapter with parallel units and without batch mode', async () => {
    vi.mocked(startNodeTestSession).mockResolvedValue({} as AdapterSession)
    let adapter = nodeTestAdapter({ command: 'bnt' })
    let context = {
      workDirectory: '/w',
      concurrency: null,
      files: [],
      root: '/',
    }
    await adapter.start(context)

    expect(adapter).toMatchObject({
      parallelUnits: true,
      name: 'node-test',
      batch: false,
      version,
    })
    expect(startNodeTestSession).toHaveBeenCalledWith(context, {
      command: 'bnt',
    })

    await nodeTestAdapter().start(context)

    expect(vi.mocked(startNodeTestSession).mock.calls[1]![1]).toStrictEqual({})
  })

  describe('dry runs', () => {
    let built: Awaited<ReturnType<typeof buildPreload>>

    beforeAll(async () => {
      built = await buildPreload('node-test')
      preload.path = built.path
    })

    afterAll(async () => {
      await built.remove()
    })

    it('reports the tests of the files that load related modules, and their output', async () => {
      let root = path.join(fixtures, 'basic')
      let work = await createWorkDirectory()
      let output: { file: string | null; text: string }[] = []
      let session = await nodeTestAdapter({ node }).start({
        onOutput: (text, file) => {
          output.push({ file, text })
        },
        workDirectory: work.path,
        concurrency: 2,
        files: [],
        root,
      })
      try {
        let math = path.join(root, 'test/math.test.js')

        expect(session.version).toBe(
          execFileSync(node, ['-p', 'process.versions.node'], {
            encoding: 'utf8',
          }).trim(),
        )
        expect(session.workers).toBe(2)
        expect(session.diagnostics).toStrictEqual([])
        await expect(session.listTestFiles()).resolves.toContain(math)

        /**
         * The first dry run runs every test file, and reports those that loaded
         * a related module.
         */
        let dry = await session.dryRun({
          related: ['fraction', 'math', 'range', 'track'].map(name =>
            path.join(root, `src/${name}.js`),
          ),
          timeouts: { file: 60_000, test: 60_000 },
          instrumented: true,
          repeat: false,
          files: null,
        })

        expect(
          dry.files.map(file => [
            path.relative(root, file.file),
            file.concurrent,
            file.loadFailed,
          ]),
        ).toStrictEqual([
          ['test/fraction.test.js', false, false],
          ['test/math.test.js', false, false],
          ['test/range.test.js', false, false],
          ['test/track.test.js', true, false],
        ])
        /**
         * Subtests are part of the test around them, and a failing todo test
         * does not fail.
         */
        expect(
          dry.tests.map(test => [
            path.basename(test.file),
            test.name,
            test.tries.map(entry => entry.failed),
          ]),
        ).toStrictEqual([
          ['fraction.test.js', 'halves', [false]],
          ['fraction.test.js', 'rounds thirds', [false]],
          ['fraction.test.js', 'divides by three', [false]],
          ['fraction.test.js', 'halves again', [false]],
          ['math.test.js', 'adds', [false]],
          ['math.test.js', 'tells positive numbers', [false]],
          ['math.test.js', 'gives the sign', [false]],
          ['range.test.js', 'clamp > keeps values in range', [false]],
          ['track.test.js', 'tracked tasks > first', [false]],
          ['track.test.js', 'tracked tasks > second', [false]],
          ['track.test.js', 'ran both at once', [false]],
        ])
        expect(
          output
            .filter(entry => entry.file === math)
            .map(entry => entry.text)
            .join(''),
        ).toContain('gives the sign')
        expect(output.every(entry => entry.file?.endsWith('.test.js'))).toBe(
          true,
        )
      } finally {
        await session.close()
        await work.remove()
      }
    }, 60_000)

    it.skipIf(!compileCache)(
      'keeps a compile cache in the work directory and runs the text each dry run serves',
      async () => {
        vi.stubEnv('NODE_DISABLE_COMPILE_CACHE', undefined)
        vi.stubEnv('NODE_COMPILE_CACHE', undefined)
        let root = path.join(fixtures, 'compile-cache')
        let work = await createWorkDirectory()
        let files = await Promise.all(
          ['src/word.js', 'src/legacy.cjs'].map(async name => {
            let file = path.join(root, name)
            let original = await readFile(file, 'utf8')
            return {
              switched: original.replace('ORIG', 'SWAP'),
              original,
              file,
            }
          }),
        )
        let related = files.map(entry => entry.file)
        let session = await nodeTestAdapter({ node }).start({
          workDirectory: work.path,
          concurrency: 1,
          files,
          root,
        })
        /**
         * Runs the test file once and tells which modules were switched and
         * whether the test failed.
         *
         * @returns Switched modules and the failures of the test's tries.
         */
        async function run(): Promise<[string[], boolean[]]> {
          let dry = await session.dryRun({
            timeouts: { file: 60_000, test: 60_000 },
            instrumented: true,
            repeat: false,
            files: null,
            related,
          })
          return [
            dry.served.map(file => path.relative(root, file)).toSorted(),
            dry.tests.flatMap(test => test.tries.map(entry => entry.failed)),
          ]
        }
        try {
          let switched = await run()
          let cache = path.join(work.path, 'compile-cache')
          let [folder] = await readdir(cache)
          let entries = await readdir(path.join(cache, folder!))
          files.length = 0

          /**
           * Node keeps the code of each path and compiles a text that changed
           * again: the second run reads the original words.
           */
          expect([switched, await run()]).toStrictEqual([
            [['src/legacy.cjs', 'src/word.js'], [true]],
            [[], [false]],
          ])
          expect(folder).toMatch(/^v\d/u)
          expect(entries.length).toBeGreaterThan(0)
        } finally {
          await session.close()
          await work.remove()
          /* Cspell:disable-next-line */
          vi.unstubAllEnvs()
        }
      },
      60_000,
    )

    it('reports the variables that an exit listener of the project reads after the end record of a test process', async () => {
      let root = path.join(fixtures, 'late')
      let work = await createWorkDirectory()
      let session = await nodeTestAdapter({ node }).start({
        workDirectory: work.path,
        concurrency: 1,
        files: [],
        root,
      })
      try {
        let dry = await session.dryRun({
          related: [path.join(root, 'src/value.js')],
          timeouts: { file: 60_000, test: 60_000 },
          instrumented: true,
          repeat: false,
          files: null,
        })

        expect(
          dry.files.map(file => [
            path.relative(root, file.file),
            file.environment,
            file.loadFailed,
          ]),
        ).toStrictEqual([['test/value.test.js', ['EXIT_CHECK'], false]])
      } finally {
        await session.close()
        await work.remove()
      }
    }, 30_000)

    it.runIf(babel)(
      "gives no dependencies to a test file whose @babel/register 8 compiles in a worker thread, which loads Babel's config and plugins where mootant does not see them",
      async () => {
        let root = path.join(fixtures, 'babel')
        let work = await createWorkDirectory()
        let session = await nodeTestAdapter({ node }).start({
          workDirectory: work.path,
          concurrency: 1,
          files: [],
          root,
        })
        try {
          let dry = await session.dryRun({
            related: [path.join(root, 'src/total.js')],
            timeouts: { file: 60_000, test: 60_000 },
            instrumented: true,
            repeat: false,
            files: null,
          })

          expect(
            dry.files.map(file => [
              path.relative(root, file.file),
              file.dependencies,
              file.loadFailed,
            ]),
          ).toStrictEqual([['test/total.test.js', null, false]])
        } finally {
          await session.close()
          await work.remove()
        }
      },
      30_000,
    )

    it.runIf(babel)(
      'serves a source that @babel/register 8 prints minified in single quotes',
      async () => {
        let root = path.join(fixtures, 'babel')
        let work = await createWorkDirectory()
        let source = path.join(root, 'src/total.js')
        let original = await readFile(source, 'utf8')
        let session = await nodeTestAdapter({ node }).start({
          files: [{ switched: `${original}\n`, file: source, original }],
          workDirectory: work.path,
          concurrency: 1,
          root,
        })
        try {
          let dry = await session.dryRun({
            timeouts: { file: 60_000, test: 60_000 },
            instrumented: true,
            related: [source],
            repeat: false,
            files: null,
          })

          expect(dry).toMatchObject({ served: [source], mismatched: [] })
        } finally {
          await session.close()
          await work.remove()
        }
      },
      30_000,
    )

    it("runs mootant's preload before the module that the NODE_OPTIONS of an env file requires, so the source it loads is served and the file it reads is a dependency, where plain node --test runs that module first", async () => {
      let root = path.join(fixtures, 'env-file')
      let work = await createWorkDirectory()
      let source = path.join(root, 'src/early.js')
      let original = await readFile(source, 'utf8')
      let session = await nodeTestAdapter({ node }).start({
        files: [{ switched: `${original}\n`, file: source, original }],
        workDirectory: work.path,
        concurrency: 1,
        root,
      })
      try {
        let dry = await session.dryRun({
          timeouts: { file: 60_000, test: 60_000 },
          instrumented: true,
          related: [source],
          repeat: false,
          files: null,
        })

        expect(dry).toMatchObject({ served: [source], mismatched: [] })
        expect(
          dry.files.map(file => [
            path.relative(root, file.file),
            file.dependencies?.includes(path.join(root, 'data/early.txt')),
            file.loadFailed,
          ]),
        ).toStrictEqual([['test/early.test.js', true, false]])
      } finally {
        await session.close()
        await work.remove()
      }
    }, 30_000)

    it('runs the test files that the test script names past its coverage tool, without a warning, where the default patterns would add a passing test file elsewhere', async () => {
      let root = path.join(fixtures, 'wrapped')
      let work = await createWorkDirectory()
      let session = await nodeTestAdapter({ node }).start({
        workDirectory: work.path,
        concurrency: 1,
        files: [],
        root,
      })
      try {
        expect(session.diagnostics).toStrictEqual([])
        await expect(session.listTestFiles()).resolves.toStrictEqual([
          path.join(root, 'test/unit/a.test.js'),
        ])
      } finally {
        await session.close()
        await work.remove()
      }
    }, 30_000)

    it('stops on a test file that fails to load without mutants', async () => {
      await expect(
        runMutants({
          builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
          cwd: path.join(fixtures, 'broken'),
          paths: ['src'],
          concurrency: 1,
          cache: false,
        }),
      ).rejects.toThrow(
        'Tests fail without mutants; fix them first (1 test file):\n  test/parse.test.js: fails outside its tests: Missing fixture data',
      )
    }, 30_000)

    it("stops on a test file that fails to load before it imports a source, with Node's error", async () => {
      await expect(
        runMutants({
          builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
          cwd: path.join(fixtures, 'missing-data'),
          paths: ['src'],
          concurrency: 1,
          cache: false,
        }),
      ).rejects.toThrow(
        "Tests fail without mutants; fix them first (1 test file):\n  test/parse.test.js: fails outside its tests: Cannot find module './data.json'",
      )
    }, 30_000)

    it('stops when test processes end before mootant sets up its module hooks', async () => {
      let original = preload.path
      preload.path = path.join(path.dirname(original), 'missing.js')
      try {
        await expect(
          runMutants({
            builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
            cwd: path.join(fixtures, 'hot'),
            paths: ['src'],
            concurrency: 1,
            cache: false,
          }),
        ).rejects.toThrow(
          'The test process of test/fib.test.js exited with code 1 before mootant set up its module hooks.',
        )
      } finally {
        preload.path = original
      }
    }, 30_000)

    it('stops on a test that hangs without mutants and names it', async () => {
      await expect(
        runMutants({
          builtIns: createBuiltIns(
            'node-test',
            shortenDryRuns(nodeTestAdapter({ node }), {
              file: 3000,
              test: 500,
            }),
          ),
          cwd: path.join(fixtures, 'stuck'),
          paths: ['src'],
          concurrency: 1,
          cache: false,
        }),
      ).rejects.toThrow(
        'Tests hang without mutants: "waits forever" in test/wait.test.js did not finish, and its worker was stopped after 0.5 s, not counting the timeout option of tests, suites and hooks; if they need longer, set --test-timeout in a node --test or tsx --test command or in nodeTestAdapter({ execArgv }), or --timeout in a borp command.',
      )
    }, 30_000)
  })

  describe('verdict equivalence', () => {
    let built: Awaited<ReturnType<typeof buildPreload>>

    beforeAll(async () => {
      built = await buildPreload('node-test')
      preload.path = built.path
    })

    afterAll(async () => {
      await built.remove()
    })

    it('lets the tests decide mutants that only make code hotter, as a plain run does', async () => {
      /**
       * Without the memo, the test evaluates mutant sites about two million
       * times in a few milliseconds, over the hit limit of its process, though
       * a plain run passes it in time.
       */
      let { original, result, rows } = await runBothWays(
        path.join(fixtures, 'hot'),
        { args: ['--test'], extension: '.js' },
      )

      expect(original).toBe(true)
      expect(result.diagnostics).toStrictEqual([])
      expect(rows).toStrictEqual(
        rows.map(row => ({ ...row, verdict: row.reference })),
      )
      expect(
        rows.filter(row => row.reference === 'survived').map(row => row.mutant),
      ).toStrictEqual([
        'src/fib.js | condition | false',
        'src/fib.js | statement-removal | ;',
      ])
      expect(result.runs).toStrictEqual({ isolated: 2, dry: 1 })
    }, 60_000)

    it('agrees with mutants applied by hand', async () => {
      let { original, result, rows } = await runBothWays(
        path.join(fixtures, 'basic'),
        { args: ['--test'], extension: '.js' },
      )

      expect(original).toBe(true)
      expect(rows).toStrictEqual(
        rows.map(row => ({ ...row, verdict: row.reference })),
      )
      expect(new Set(rows.map(row => row.reference))).toStrictEqual(
        new Set(['survived', 'Timeout', 'killed']),
      )
      /**
       * Only units that hung are reported. Some Node versions end a process
       * whose test waits on a promise nothing settles, so only the loop of
       * `pause` hangs on every version.
       */
      expect(
        result.diagnostics.map(diagnostic => diagnostic.code),
      ).toStrictEqual(result.diagnostics.map(() => 'worker-hang'))
      expect(result.diagnostics.map(diagnostic => diagnostic.file)).toContain(
        'test/pause.test.js',
      )
      expect(result.mode).toBe('isolated')
      expect(
        result.results
          .filter(entry => entry.status === 'Survived')
          .every(entry => entry.path === 'isolated'),
      ).toBe(true)
      expect(
        pick(result.results, [
          /**
           * A later test sees the state the mutant left, never reaching it.
           */
          'src/counter.js | assignment-operator | count -= 1',
          /**
           * Only the suite's `after` hook sees what `register` returns, which
           * its `before` hook reached first; `size` fails the test.
           */
          'src/registry.js | return-value | 0',
          /**
           * The root `afterEach` of the test file fails.
           */
          'src/ledger.js | assignment-operator | balance -= amount',
          /**
           * The listener fails after the test returned.
           */
          "src/announce.js | string-literal | ''",
          /**
           * The test process kills itself.
           */
          'src/guard.js | condition | true',
          /**
           * The module throws while it loads.
           */
          'src/schema.js | comparison-operator | true',
          /**
           * Module-level code, reached before the first test.
           */
          'src/limits.js | arithmetic-operator | 2 / 5',
          /**
           * The second caller loops without awaiting.
           */
          'src/queue.js | missing-await | busy',
          /**
           * The test loops without reaching the mutant.
           */
          'src/pause.js | boolean-literal | true',
          /**
           * A failing todo test does not fail the run.
           */
          'src/fraction.js | arithmetic-operator | value * 3',
          /**
           * The root `after` hook of the test file fails.
           */
          'src/tally.js | arithmetic-operator | value / 2',
          /**
           * A failing todo test explains the failing exit code.
           */
          'src/status.js | comparison-operator | value != 10',
          /**
           * Only a test that `only` would leave out fails.
           */
          'src/solo.js | arithmetic-operator | value / 3',
          /**
           * Only todo tests that a helper module declares fail.
           */
          'src/backlog.js | arithmetic-operator | points / 2',
          /**
           * The test after them fails too.
           */
          'src/backlog.js | number-literal | 3',
          /**
           * Tests of a todo suite and subtests of a todo test fail, which fails
           * the run where Node does not mark them todo too.
           */
          'src/backlog.js | arithmetic-operator | points * people',
          /**
           * A test that marks itself todo under the mutant fails, in a file
           * whose dry run had no todo test.
           */
          'src/deferral.js | comparison-operator | true',
          /**
           * Todo tests throw after they returned, and node:test gives the
           * errors to them.
           */
          'src/drift.js | comparison-operator | value != 10',
          /**
           * A suite `before` hook fails next to a failing todo test.
           */
          'src/gate.js | comparison-operator | false',
        ]),
      ).toStrictEqual([
        "src/announce.js | string-literal | '' | Killed | stray-error | -",
        'src/backlog.js | arithmetic-operator | points / 2 | Survived | - | -',
        'src/backlog.js | number-literal | 3 | Killed | assertion | -',
        (
          rows.find(
            row =>
              row.mutant ===
              'src/backlog.js | arithmetic-operator | points * people',
          )!.reference === 'killed'
        ) ?
          'src/backlog.js | arithmetic-operator | points * people | Killed | assertion | -'
        : 'src/backlog.js | arithmetic-operator | points * people | Survived | - | -',
        'src/counter.js | assignment-operator | count -= 1 | Killed | assertion | -',
        'src/deferral.js | comparison-operator | true | Survived | - | -',
        'src/drift.js | comparison-operator | value != 10 | Survived | - | -',
        'src/fraction.js | arithmetic-operator | value * 3 | Survived | - | -',
        'src/gate.js | comparison-operator | false | Killed | hook-error | static',
        'src/guard.js | condition | true | Killed | crash | -',
        'src/ledger.js | assignment-operator | balance -= amount | Killed | assertion | -',
        'src/limits.js | arithmetic-operator | 2 / 5 | Killed | assertion | static',
        'src/pause.js | boolean-literal | true | Timeout | hang | static',
        'src/queue.js | missing-await | busy | Timeout | hit-limit | -',
        /**
         * Node 22 passes a run whose suite `after` hook fails.
         */
        major === 22 ?
          'src/registry.js | return-value | 0 | Survived | - | static'
        : 'src/registry.js | return-value | 0 | Killed | hook-error | static',
        'src/registry.js | return-value | 0 | Killed | assertion | -',
        'src/schema.js | comparison-operator | true | Killed | load-error | static',
        'src/solo.js | arithmetic-operator | value / 3 | Killed | assertion | -',
        'src/status.js | comparison-operator | value != 10 | Survived | - | -',
        'src/tally.js | arithmetic-operator | value / 2 | Killed | hook-error | -',
      ])
    }, 120_000)

    it('agrees with mutants applied by hand under a legacy loader that loads the modules itself, with a setup file that loads one', async () => {
      /**
       * Yarn's Plug'n'Play runs tests so, its loader in NODE_OPTIONS. Node runs
       * the modules of --require flags again in the thread of the loader's
       * hooks, where some versions, such as 22.15 to 22.23 and 24.11, cannot
       * require() mootant's preload, so a module that requires it in the main
       * thread only goes first.
       */
      let flags = [
        '--require',
        './setup.cjs',
        '--experimental-loader',
        './loader.mjs',
      ]
      let { original, result, rows } = await runBothWays(
        path.join(fixtures, 'loader'),
        {
          env: { NODE_OPTIONS: '--experimental-loader ./loader.mjs' },
          command: 'node --require ./setup.cjs --test',
          args: [...flags, '--test'],
          extension: '.js',
        },
      )

      expect(original).toBe(true)
      expect(
        result.diagnostics.map(diagnostic => diagnostic.code),
      ).toStrictEqual(['config-overridden'])
      expect(rows).toStrictEqual(
        rows.map(row => ({ ...row, verdict: row.reference })),
      )
      expect(new Set(rows.map(row => row.reference))).toStrictEqual(
        new Set(['survived', 'killed']),
      )
      expect(
        new Set(rows.map(row => row.mutant.split(' | ', 1)[0])),
      ).toStrictEqual(new Set(['src/label.cjs', 'src/age.js']))
    }, 60_000)

    it('keeps the names CommonJS exports through descriptors and reexports', async () => {
      /**
       * Node 22.15 to 22.22.2 and 24.0 to 24.11.0 compile these modules past
       * _compile once a module hook is registered, so their exports must still
       * come from the original text, and a module outside the switch plan that
       * they require in a cycle must still run once.
       */
      let { original, result, rows } = await runBothWays(
        path.join(fixtures, 'exports'),
        { args: ['--test'], extension: '.js' },
      )
      let decided = rows.filter(row => row.verdict !== 'Ignored')

      expect(original).toBe(true)
      expect(result.diagnostics).toStrictEqual([])
      expect(decided).toStrictEqual(
        decided.map(row => ({ ...row, verdict: row.reference })),
      )
      expect(decided).toHaveLength(rows.length - 1)
    }, 120_000)

    it('never runs a test file twice at once', async () => {
      /**
       * Every unit of the test file uses one fixed file, so two units that ran
       * at once would kill equivalent mutants.
       */
      let { original, result, rows } = await runBothWays(
        path.join(fixtures, 'shared'),
        { args: ['--test'], extension: '.js' },
      )

      expect(original).toBe(true)
      expect(result.diagnostics).toStrictEqual([])
      expect(rows).toStrictEqual(
        rows.map(row => ({ ...row, verdict: row.reference })),
      )
      expect(
        rows.filter(row =>
          [
            'src/render.js | comparison-operator | count != 1',
            'src/render.js | arithmetic-operator | count / 2',
          ].includes(row.mutant),
        ),
      ).toStrictEqual([
        expect.objectContaining({ reference: 'killed' }),
        expect.objectContaining({ reference: 'survived' }),
      ])
    }, 60_000)

    it('kills a mutant by the exit code that an exit listener of the project sets after the end record, as a plain run fails, and gives its units the variable the listener reads', async () => {
      vi.stubEnv('EXIT_CHECK', '1')
      let adapter = nodeTestAdapter({ node })
      let inputs: (RunInputs | undefined | null)[] = []
      try {
        let result = await runMutants({
          builtIns: createBuiltIns('node-test', {
            ...adapter,
            start: async context => {
              let session = await adapter.start(context)
              return {
                ...session,
                runIsolated: async plan => {
                  let isolated = await session.runIsolated(plan)
                  inputs.push(...isolated.units.map(facts => facts.inputs))
                  return isolated
                },
              }
            },
          }),
          cwd: path.join(fixtures, 'late'),
          paths: ['src'],
          concurrency: 1,
          cache: false,
        })

        expect(
          result.results.map(entry => [
            describeMutant(entry),
            entry.status,
            entry.cause,
          ]),
        ).toStrictEqual([
          ['src/value.js | number-literal | 2', 'Killed', 'hook-error'],
        ])
        expect(inputs.map(entry => entry?.environment)).toStrictEqual([
          ['EXIT_CHECK'],
          ['EXIT_CHECK'],
        ])
      } finally {
        /* Cspell:disable-next-line */
        vi.unstubAllEnvs()
      }
    }, 60_000)

    it.each([
      { listener: 'evaluates sites past the hit limit', fixture: 'late-hits' },
      { listener: 'runs for seconds', fixture: 'exit-wait' },
    ])(
      'gives the verdict of a plain run to a mutant of a test file whose exit listener $listener after the end record',
      async ({ fixture }) => {
        let result = await runMutants({
          builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
          cwd: path.join(fixtures, fixture),
          paths: ['src'],
          concurrency: 1,
          cache: false,
        })

        expect(
          result.results.map(entry => [
            describeMutant(entry),
            entry.status,
            entry.cause,
          ]),
        ).toStrictEqual([
          ['src/value.js | number-literal | 2', 'Survived', null],
        ])
      },
      60_000,
    )

    it('runs a unit once more when something else kills its process, and takes the verdict of that run', async () => {
      let directory = await mkdtemp(path.join(tmpdir(), 'mootant-killed-'))
      let log = path.join(directory, 'processes')
      let root = path.join(fixtures, 'killed')
      try {
        let listing = await listMutants({ paths: ['src'], cwd: root })
        let { id } = listing.files[0]!.mutants.find(
          mutant => mutant.replacement === 'percent >= 100',
        )!
        /**
         * The test file kills the second process that runs it, the first unit
         * after the dry run, as something outside the run would; no test checks
         * a percent of exactly 100.
         */
        let result = await runMutants({
          builtIns: createBuiltIns(
            'node-test',
            nodeTestAdapter({ env: { KILL_LOG: log }, node }),
          ),
          mutantIds: [id],
          paths: ['src'],
          concurrency: 1,
          cache: false,
          cwd: root,
        })

        expect(
          result.results.map(entry => [
            describeMutant(entry),
            entry.status,
            entry.cause,
          ]),
        ).toStrictEqual([
          [
            'src/price.js | comparison-operator | percent >= 100',
            'Survived',
            null,
          ],
        ])
        expect(result.diagnostics).toStrictEqual([])
        await expect(readFile(log, 'utf8')).resolves.toMatch(/^(?:\d+\n){3}$/u)
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }, 60_000)

    it('counts a kill once a second unit repeats it, so a test that failed only in the first unit gives Survived and a warning, while a real failure stays Killed', async () => {
      let directory = await mkdtemp(path.join(tmpdir(), 'mootant-chance-'))
      let root = path.join(fixtures, 'chance')
      try {
        let listing = await listMutants({ paths: ['src'], cwd: root })
        let ids = ['percent >= 100', 'price + (price * percent) / 100'].map(
          replacement =>
            listing.files[0]!.mutants.find(
              mutant => mutant.replacement === replacement,
            )!.id,
        )
        /**
         * "takes everything off at 100 percent" fails only in the first process
         * where `percent >= 100` makes the discount throw, as a test that fails
         * by chance would, while `price +` fails both tests in every process.
         */
        let result = await runMutants({
          builtIns: createBuiltIns(
            'node-test',
            nodeTestAdapter({ env: { CHANCE_LOG: directory }, node }),
          ),
          mutantIds: ids,
          paths: ['src'],
          concurrency: 1,
          cache: false,
          cwd: root,
        })

        expect(
          result.results.map(entry => [
            describeMutant(entry),
            entry.status,
            entry.cause,
            entry.tries,
          ]),
        ).toStrictEqual([
          [
            'src/price.js | comparison-operator | percent >= 100',
            'Survived',
            null,
            2,
          ],
          [
            'src/price.js | arithmetic-operator | price + (price * percent) / 100',
            'Killed',
            'assertion',
            2,
          ],
        ])
        expect(result.runs.isolated).toBe(2)
        expect(result.diagnostics).toStrictEqual([
          {
            message: expect.stringMatching(
              /^The test file test\/price\.test\.js failed with mutant .+ and passed when it ran again, so the failure did not count: "[^"]*takes everything off at 100 percent" /u,
            ) as string,
            file: 'test/price.test.js',
            code: 'unconfirmed-kill',
            severity: 'warning',
            column: null,
            line: null,
          },
        ])
        await expect(
          readFile(path.join(directory, 'failed'), 'utf8'),
        ).resolves.toMatch(/^\d+\n$/u)
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    }, 60_000)

    it('runs a unit once more when a failed suite hook or a failed load kept its tests from reaching the mutant, and takes the verdict of that run', async () => {
      let loads = await mkdtemp(path.join(tmpdir(), 'mootant-loads-'))
      try {
        /**
         * In the first unit of each mutant, the suite hook of sum.test.js
         * fails, as a busy port would make it, and difference.test.js fails to
         * load, as a service that is down would make it; both.test.js reaches
         * the mutant of `sum` and checks nothing.
         */
        let result = await runMutants({
          builtIns: createBuiltIns(
            'node-test',
            nodeTestAdapter({ env: { MOOTANT_LOADS: loads }, node }),
          ),
          cwd: path.join(fixtures, 'stopped'),
          paths: ['src'],
          concurrency: 2,
          cache: false,
        })

        expect(
          result.results.map(entry => [
            describeMutant(entry),
            entry.status,
            entry.cause,
          ]),
        ).toStrictEqual([
          [
            'src/difference.js | arithmetic-operator | left + right',
            'Killed',
            'assertion',
          ],
          ['src/sum.js | arithmetic-operator | left', 'Killed', 'assertion'],
        ])
        expect(result.diagnostics).toStrictEqual([])
        expect(result.runs).toStrictEqual({ isolated: 3, dry: 1 })
        await expect(
          Promise.all(
            ['sum', 'difference'].map(name =>
              readFile(path.join(loads, name), 'utf8'),
            ),
          ),
        ).resolves.toStrictEqual([
          'load\nload\nload\nload\n',
          'load\nload\nload\nload\n',
        ])
      } finally {
        await rm(loads, { recursive: true, force: true })
      }
    }, 60_000)

    it('takes a test that reaches the mutant as run when its name changes in every process, even after another test failed before the mutant was reached', async () => {
      let loads = await mkdtemp(path.join(tmpdir(), 'mootant-loads-'))
      try {
        /**
         * The test that reaches the mutant checks nothing and holds the process
         * id in its name; the test before it fails in every unit.
         */
        let result = await runMutants({
          builtIns: createBuiltIns(
            'node-test',
            nodeTestAdapter({ env: { MOOTANT_LOADS: loads }, node }),
          ),
          cwd: path.join(fixtures, 'renamed'),
          paths: ['src'],
          concurrency: 1,
          cache: false,
        })

        expect(
          result.results.map(entry => [
            describeMutant(entry),
            entry.status,
            entry.cause,
          ]),
        ).toStrictEqual([
          ['src/sum.js | arithmetic-operator | left', 'Survived', null],
        ])
        expect(result.diagnostics).toStrictEqual([])
        expect(result.runs).toStrictEqual({ isolated: 1, dry: 1 })
        await expect(readFile(path.join(loads, 'sum'), 'utf8')).resolves.toBe(
          'load\nload\n',
        )
      } finally {
        await rm(loads, { recursive: true, force: true })
      }
    }, 60_000)

    it('runs no module of the project in a spare process before its unit, and shows tests what a new process shows', async () => {
      let journal = await mkdtemp(path.join(tmpdir(), 'mootant-spare-'))
      /**
       * Runs the mutants of the fixture with or without spare processes.
       *
       * @param spares - Whether the session may start spare processes.
       * @returns The verdicts, what every test process showed its tests, with
       *   `BABEL_CACHE_PATH` cut to its file name, since it points into the
       *   run's own work directory, and whether one found the lock of another
       *   taken.
       */
      async function observe(spares: boolean): Promise<{
        verdicts: string[][]
        contended: boolean
        seen: string[]
        taken: number
      }> {
        let taken = 0
        let { createSpareProcesses: create } = await vi.importActual<
          typeof SpareProcesses
        >('../../../adapters/shared/create-spare-processes')
        vi.mocked(createSpareProcesses).mockImplementation((handle, jobs) => {
          let created = create(handle, jobs)
          return {
            take: (index, fresh) => {
              let spare = created.take(index, fresh)
              taken += spare === null ? 0 : 1
              return spare
            },
            stop: created.stop,
          }
        })
        vi.mocked(readPreforkSwitch).mockReturnValueOnce(spares)
        await rm(journal, { recursive: true, force: true })
        await mkdir(journal)
        let result = await runMutants({
          builtIns: createBuiltIns(
            'node-test',
            nodeTestAdapter({ env: { SPARE_JOURNAL: journal }, node }),
          ),
          cwd: path.join(fixtures, 'spare'),
          paths: ['src'],
          concurrency: 2,
          cache: false,
        })
        let names = await readdir(journal)
        return {
          seen: (
            await Promise.all(
              names
                .filter(name => name.endsWith('.json'))
                .map(name => readFile(path.join(journal, name), 'utf8')),
            )
          )
            .map(text =>
              text.replace(
                /"BABEL_CACHE_PATH","[^"]*babel\.json"/u,
                '"BABEL_CACHE_PATH","babel.json"',
              ),
            )
            .toSorted(),
          verdicts: result.results.map(entry => [
            describeMutant(entry),
            entry.status,
          ]),
          contended: names.includes('contended'),
          taken,
        }
      }

      try {
        let fresh = await observe(false)
        let spared = await observe(true)

        expect(fresh.taken).toBe(0)
        expect(spared.taken).toBeGreaterThan(0)
        expect(fresh.contended).toBe(false)
        expect(spared.contended).toBe(false)
        expect(spared.verdicts).toStrictEqual(fresh.verdicts)
        expect(fresh.verdicts.length).toBeGreaterThan(1)
        expect(spared.seen).toStrictEqual(fresh.seen)
        expect(JSON.parse(fresh.seen[0]!)).toMatchObject({
          execArgv: expect.arrayContaining(['./lock.js']) as unknown,
          send: 'undefined',
          connected: null,
          third: 'open',
        })
      } finally {
        vi.mocked(createSpareProcesses).mockReset()
        await rm(journal, { recursive: true, force: true })
      }
    }, 60_000)

    it('ends a spare process before any module of the project loads once mootant is gone', async () => {
      let directory = await mkdtemp(path.join(tmpdir(), 'mootant-orphan-'))
      let loaded = path.join(directory, 'loaded')
      let file = path.join(directory, 'a.test.mjs')
      await writeFile(
        file,
        `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(loaded)}, '')\n`,
      )
      let parent = spawn(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          `import { spawn } from 'node:child_process'
          let child = spawn(${JSON.stringify(node)}, ['--import', ${JSON.stringify(pathToFileURL(built.path).href)}, ${JSON.stringify(file)}], {
            env: { ...process.env, MOOTANT_UNIT_FD: '3' },
            stdio: ['ignore', 'ignore', 'ignore', 'pipe'],
            detached: true,
          })
          console.log(child.pid)
          setInterval(() => {}, 1000)`,
        ],
        { stdio: ['ignore', 'pipe', 'inherit'] },
      )
      let pid = await new Promise<number>(resolve => {
        parent.stdout.once('data', (text: Buffer) => {
          resolve(Number(text.toString()))
        })
      })
      /**
       * Tells whether the spare still runs.
       *
       * @returns Whether its process exists.
       */
      function isAlive(): boolean {
        try {
          process.kill(pid, 0)
          return true
        } catch {
          return false
        }
      }
      await setTimeout(500)

      expect(isAlive()).toBe(true)

      parent.kill('SIGKILL')
      let deadline = Date.now() + 2000
      /**
       * Waits until the spare ended or two seconds passed.
       *
       * @returns Resolves then.
       */
      async function waitForEnd(): Promise<void> {
        if (isAlive() && Date.now() < deadline) {
          await setTimeout(50)
          await waitForEnd()
        }
      }
      await waitForEnd()

      expect(isAlive()).toBe(false)
      expect(existsSync(loaded)).toBe(false)

      await rm(directory, { recursive: true, force: true })
    }, 20_000)

    it('gives the verdicts of the default mode with parallel units where no test shares a resource', async () => {
      /**
       * Runs the mutants of the fixture and lists what decided each of them.
       *
       * @param parallelUnits - Whether units of one test file run at once.
       * @returns Description, status and cause, the test and test file of the
       *   verdict, and the units that ran it, per mutant in run order.
       */
      async function decide(parallelUnits: boolean): Promise<unknown[][]> {
        let result = await runMutants({
          builtIns: createBuiltIns('node-test', nodeTestAdapter({ node })),
          cwd: path.join(fixtures, 'basic'),
          paths: ['src'],
          concurrency: 2,
          parallelUnits,
          cache: false,
        })
        return result.results.map(entry => [
          describeMutant(entry),
          entry.status,
          entry.cause,
          entry.killedBy,
          entry.killedIn,
          entry.tries,
        ])
      }

      let serial = await decide(false)

      await expect(decide(true)).resolves.toStrictEqual(serial)
    }, 120_000)

    it('agrees with mutants applied by hand in TypeScript, and runs fast mode as the default', async () => {
      /**
       * Node 20 has no type stripping, so the tests load through tsx there,
       * found from this repository, since the copies of the reference have no
       * dependencies.
       */
      let flags =
        major >= 22 ?
          ['--experimental-strip-types']
        : ['--import', import.meta.resolve('tsx')]
      let options = {
        command: ['node', '--test', ...flags, 'test/format.test.ts'].join(' '),
        args: ['--test', ...flags],
        extension: '.ts',
      }
      let root = path.join(fixtures, 'typescript')
      let isolated = await runBothWays(root, options)
      let fast = await runBothWays(root, { ...options, fast: true })

      expect(isolated.original).toBe(true)
      expect(isolated.result.diagnostics).toStrictEqual([])
      expect(isolated.rows).toStrictEqual(
        isolated.rows.map(row => ({ ...row, verdict: row.reference })),
      )
      expect(new Set(isolated.rows.map(row => row.reference))).toStrictEqual(
        new Set(['survived', 'killed']),
      )
      expect(fast.rows).toStrictEqual(isolated.rows)
      expect(fast.result.mode).toBe('isolated')
      expect(fast.events.filter(event => event.kind === 'note')).toStrictEqual([
        {
          message:
            'node-test has no batch mode, so fast mode runs every mutant isolated, as a run without --fast does.',
          kind: 'note',
        },
      ])
    }, 60_000)

    it.skipIf(major < 22 || (major === 22 && minor < 13))(
      'agrees with mutants applied by hand in snapshot tests',
      async () => {
        let { original, result, rows } = await runBothWays(
          path.join(fixtures, 'snapshot'),
          { args: ['--test'], extension: '.js' },
        )

        expect(original).toBe(true)
        expect(result.diagnostics).toStrictEqual([])
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(new Set(rows.map(row => row.reference))).toStrictEqual(
          new Set(['survived', 'killed']),
        )
      },
      60_000,
    )

    it('skips only the message mutants of logging calls and runs the rest as by hand', async () => {
      let directory = path.join(fixtures, 'logging')
      let { original, result, rows } = await runBothWays(directory, {
        args: ['--test'],
        extension: '.js',
      })
      let listing = await listMutants({
        paths: ['src'],
        cwd: directory,
        skipped: true,
      })
      let { skipped, source } = listing.files[0]!

      expect(original).toBe(true)
      expect(rows).toStrictEqual(
        rows.map(row => ({ ...row, verdict: row.reference })),
      )
      /**
       * Texts of messages and removals of global console calls with plain
       * arguments are skipped, and never run.
       */
      expect(
        skipped
          .filter(entry => entry.rule === 'log-message')
          .map(entry => [
            source!.slice(entry.start, entry.end),
            entry.replacement,
          ]),
      ).toStrictEqual([
        ["'skipped'", "''"],
        ["console.warn('done')", ';'],
        ["'done'", "''"],
        ["'sent'", "''"],
        ["'done'", "''"],
        ['console.error()', ';'],
        ["'ready'", "''"],
      ])
      /**
       * The rest runs like other code: the branch of a template, removals whose
       * argument or receiver throws, `?.`, format directives, also escaped, and
       * the messages of a `log` function the file declares and of a `console`
       * parameter, and the removal of a call of a parameter that may be null.
       */
      expect(
        result.results.map(entry => [
          source!.slice(entry.mutant.start, entry.mutant.end),
          entry.mutant.replacement,
          entry.status,
        ]),
      ).toStrictEqual([
        [
          `\`found \${count} \${count === 1 ? 'entry' : 'entries'}\``,
          `\`\${count}\${count === 1 ? 'entry' : 'entries'}\``,
          'Killed',
        ],
        ['count === 1', 'count <= 1', 'Survived'],
        ['count === 1', 'count >= 1', 'Killed'],
        ['count === 1', 'false', 'Survived'],
        ["'entry'", "''", 'NoCoverage'],
        ["'entries'", "''", 'Killed'],
        ["console.warn('skipped', reason)", ';', 'Survived'],
        ['reason.length', '0', 'Killed'],
        ['console.log(user.name)', ';', 'Killed'],
        ["context.logger.info('sent')", ';', 'Killed'],
        ["logger?.info('done')", "logger.info('done')", 'Killed'],
        ["logger?.info('done')", ';', 'Survived'],
        ["'finished'", "''", 'Killed'],
        ["'%j'", "''", 'Killed'],
        ['`\\x25j`', '``', 'Killed'],
        ['[]', '[undefined]', 'Killed'],
        ['entries.push(text)', ';', 'Killed'],
        ["'built'", "''", 'Killed'],
        ["logger.info('ready')", ';', 'Killed'],
        ["'kept'", "''", 'Killed'],
      ])
    }, 60_000)
  })

  describe('cache', () => {
    let built: Awaited<ReturnType<typeof buildPreload>>

    beforeAll(async () => {
      built = await buildPreload('node-test')
      preload.path = built.path
    })

    afterAll(async () => {
      await built.remove()
    })

    it('runs mutants again after a change of a file of the workspace that tests read outside the root, and reuses the saved dry run while nothing changed', async () => {
      let workspace = await realpath(
        await mkdtemp(path.join(tmpdir(), 'mootant-workspace-')),
      )
      try {
        await cp(path.join(fixtures, 'workspace'), workspace, {
          recursive: true,
        })
        await writeFile(
          path.join(workspace, 'pnpm-lock.yaml'),
          "lockfileVersion: '9.0'\n",
        )
        /**
         * Files modified in the millisecond a run starts count as changed
         * during it.
         */
        await setTimeout(5)
        let root = path.join(workspace, 'packages/app')
        let snapshot = getDrySnapshotPath(root)
        let first = await runCached(root, true)
        await rm(snapshot)
        let unchanged = await runCached(root, true)

        expect(first.diagnostics).toStrictEqual([])
        expect(listVerdicts(unchanged)).toStrictEqual(
          listVerdicts(first).map(([replacement, status]) => [
            replacement,
            status,
            true,
          ]),
        )
        expect(unchanged.runs).toStrictEqual({ dry: 1 })

        await writeFile(
          path.join(workspace, 'fixtures/limits.json'),
          '{ "age": 18 }\n',
        )
        await setTimeout(5)
        let changed = await runCached(root, true)
        let fresh = await runCached(root, false)

        expect(listVerdicts(changed)).toStrictEqual(
          listVerdicts(fresh).map(([replacement, status]) => [
            replacement,
            status,
            false,
          ]),
        )
        expect(listVerdicts(changed)).toStrictEqual([
          ['age > 18', 'Killed', false],
          ['age == 18', 'Survived', false],
          ['age >= 17', 'Survived', false],
        ])

        await rm(snapshot)
        let again = await runCached(root, true)
        let started = vi.mocked(startNodeTestSession).mock.calls.length
        let replayed = await runCached(root, true)

        expect(listVerdicts(again)).toStrictEqual(
          listVerdicts(fresh).map(([replacement, status]) => [
            replacement,
            status,
            true,
          ]),
        )
        expect(again.runs).toStrictEqual({ dry: 1 })
        expect(replayed.runs).toStrictEqual({})
        expect(listVerdicts(replayed)).toStrictEqual(listVerdicts(again))
        expect(vi.mocked(startNodeTestSession).mock.calls).toHaveLength(started)
      } finally {
        await rm(workspace, { recursive: true, force: true })
      }
    }, 120_000)

    it('runs mutants again after a change of a file an installed package imports itself, as the lockfile stays the same', async () => {
      let root = await realpath(
        await mkdtemp(path.join(tmpdir(), 'mootant-dependency-')),
      )
      try {
        await cp(path.join(fixtures, 'dependency'), root, { recursive: true })
        await writeLimitsPackage(root, 30)
        let first = await runCached(root, true)
        await rm(getDrySnapshotPath(root))
        let unchanged = await runCached(root, true)

        expect(first.diagnostics).toStrictEqual([])
        expect(unchanged.results.every(entry => entry.cached)).toBe(true)
        expect(unchanged.runs).toStrictEqual({ dry: 1 })

        await writeLimitsPackage(root, 18)
        let changed = await runCached(root, true)
        let fresh = await runCached(root, false)

        expect(listVerdicts(changed)).toStrictEqual(
          listVerdicts(fresh).map(([replacement, status]) => [
            replacement,
            status,
            false,
          ]),
        )
        expect(listVerdicts(changed)).toStrictEqual([
          ['age > 18', 'Killed', false],
          ['age == 18', 'Survived', false],
          ['age >= 17', 'Survived', false],
        ])
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }, 120_000)

    it('gives the verdicts of a run without the cache after a variable that an exit listener of the project reads after the end record changes, either way', async () => {
      let copies: string[] = []
      /**
       * Copies `late` into a directory of its own, removed after the test.
       *
       * @returns Root of the copy.
       */
      async function copyLate(): Promise<string> {
        let root = await realpath(
          await mkdtemp(path.join(tmpdir(), 'mootant-late-')),
        )
        copies.push(root)
        await cp(path.join(fixtures, 'late'), root, { recursive: true })
        return root
      }
      /**
       * Runs the mutants of a copy of `late` with EXIT_CHECK set.
       *
       * @param root - Root of the copy.
       * @param value - Value of EXIT_CHECK.
       * @param cache - Whether the run uses the cache.
       * @returns Replacement and status of each mutant, and whether the verdict
       *   came from the cache.
       */
      async function runLate(
        root: string,
        value: string,
        cache = true,
      ): Promise<[string, string, boolean][]> {
        vi.stubEnv('EXIT_CHECK', value)
        return listVerdicts(await runCached(root, cache))
      }
      try {
        let failing = await copyLate()
        let passing = await copyLate()
        /**
         * Files modified in the millisecond a run starts count as changed
         * during it.
         */
        await setTimeout(5)

        let runs = [
          await runLate(failing, '1'),
          await runLate(failing, '0'),
          await runLate(failing, '0', false),
          await runLate(passing, '0'),
          await runLate(passing, '1'),
          await runLate(passing, '1', false),
        ]

        expect(runs).toStrictEqual(
          [
            'Killed',
            'Survived',
            'Survived',
            'Survived',
            'Killed',
            'Killed',
          ].map(status => [['2', status, false]]),
        )
      } finally {
        await Promise.all(
          copies.map(root => rm(root, { recursive: true, force: true })),
        )
        /* Cspell:disable-next-line */
        vi.unstubAllEnvs()
      }
    }, 120_000)

    it('gives the verdicts of a run without the cache after a CI run id changes that an exit listener of the project reads right after it lists the variables, where an error ends the process at once, and reuses those of a test file that lists nothing', async () => {
      let root = await realpath(
        await mkdtemp(path.join(tmpdir(), 'mootant-ci-run-')),
      )
      /**
       * Runs the mutants of the copy with GITHUB_SHA set.
       *
       * @param sha - Value of GITHUB_SHA.
       * @param cache - Whether the run uses the cache.
       * @returns Replacement and status of each mutant, and whether the verdict
       *   came from the cache.
       */
      async function runSha(
        sha: string,
        cache = true,
      ): Promise<[string, string, boolean][]> {
        vi.stubEnv('GITHUB_SHA', sha)
        return listVerdicts(await runCached(root, cache))
      }
      try {
        await cp(path.join(fixtures, 'ci-run'), root, { recursive: true })
        /**
         * Files modified in the millisecond a run starts count as changed
         * during it.
         */
        await setTimeout(5)

        let runs = [
          await runSha('A'),
          await runSha('B'),
          await runSha('B', false),
        ]

        expect(runs).toStrictEqual([
          [
            ['true', 'Killed', false],
            ['2', 'Killed', false],
          ],
          [
            ['true', 'Survived', false],
            ['2', 'Killed', true],
          ],
          [
            ['true', 'Survived', false],
            ['2', 'Killed', false],
          ],
        ])
      } finally {
        await rm(root, { recursive: true, force: true })
        /* Cspell:disable-next-line */
        vi.unstubAllEnvs()
      }
    }, 120_000)
  })
})
