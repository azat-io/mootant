import {
  beforeEach,
  afterEach,
  beforeAll,
  describe,
  afterAll,
  expect,
  it,
  vi,
} from 'vitest'
import {
  writeFile,
  readFile,
  readdir,
  mkdtemp,
  stat,
  rm,
} from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaAdapterOptions } from '../../../adapters/mocha/types/mocha-adapter-options'
import type { AdapterSession } from '../../../types/adapter/adapter-session'
import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { DryRunRequest } from '../../../types/adapter/dry-run-request'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { readNodeRuntime } from '../../../adapters/shared/read-node-runtime'
import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { meetsBabelEngines } from '../../helpers/meets-babel-engines'
import { compareCodeUnits } from '../../../core/compare-code-units'
import { createMochaScope } from '../../helpers/create-mocha-scope'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { mochaAdapter } from '../../../adapters/mocha/index'
import { buildPreload } from '../../helpers/build-preload'
import { applyMutant } from '../../helpers/apply-mutant'
import { listMutants } from '../../../core/list-mutants'
import { runMutants } from '../../../core/run-mutants'

/**
 * What a run of one mutant of a copy of a fixture gave.
 */
interface LoaderRun {
  /**
   * Facts of the isolated units of the mutant, in the order they ran; null for
   * a unit without facts.
   */
  units: (IsolatedFacts | null)[]

  /**
   * Warnings and errors the run reported.
   */
  diagnostics: Diagnostic[]

  /**
   * Verdict of the mutant.
   */
  verdict: MutantResult

  /**
   * Switched files whose loaded text differed in the dry runs, relative to the
   * root.
   */
  mismatched: string[]

  /**
   * Switched files that the dry runs served, relative to the root.
   */
  served: string[]
}

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/mocha/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

/**
 * Copies of fixtures and sessions of the current test, which `cleanUp` removes
 * and closes.
 */
let { clearVariables, createProject, directories, cleanUp, start } =
  createMochaScope()

/**
 * Directory where `readNodeRuntime` below writes what the Node of this process
 * answers, removed once it has read them.
 */
let answers = await mkdtemp(path.join(tmpdir(), 'mootant-runtime-'))

/**
 * Whether the Node of this process, which runs the test processes, compiles
 * CommonJS modules through `Module.prototype._compile` beside a synchronous
 * module hook, and whether it strips the types of TypeScript files by default.
 * Node 22.15 to 22.22.2 and 24.0 to 24.11.0 do not compile so, and there the
 * adapter refuses tsx, which registers asynchronous hooks beside it. Types are
 * stripped from Node 22.18, and the spec of the fixture's config takes a test
 * of a TypeScript ES module.
 */
let { typescript, compiles } = await readNodeRuntime(process.execPath, answers)
await rm(answers, { recursive: true, force: true })

/**
 * Whether `@babel/register` 8 runs on the Node of this process, which runs the
 * test processes.
 */
let babel = meetsBabelEngines()

/**
 * Runs one mutant of a copy of a fixture, as `mootant run --mutant` does on the
 * directory of the mutant's file with two workers and no cache, and keeps what
 * the session's dry runs served and found mismatched, and the facts of its
 * isolated units.
 *
 * @param root - Root of the copy.
 * @param description - The mutant, as its file, mutator and replacement joined
 *   by `|`.
 * @param options - Options of the adapter.
 * @returns What the run gave.
 * @throws {Error} When the fixture has no mutant of the description, or more
 *   than one.
 */
async function runLoader(
  root: string,
  description: string,
  options: MochaAdapterOptions = {},
): Promise<LoaderRun> {
  let directory = path.dirname(description.split(' | ', 1)[0]!)
  let listing = await listMutants({ paths: [directory], cwd: root })
  let [found, ...others] = listing.files
    .flatMap(file => file.mutants)
    .filter(
      mutant =>
        [mutant.file, mutant.mutator, mutant.replacement].join(' | ') ===
        description,
    )
  if (found === undefined || others.length > 0) {
    throw new Error(`The fixture has no single mutant ${description}.`)
  }
  let adapter = mochaAdapter(options)
  let units: (IsolatedFacts | null)[] = []
  let mismatched: string[] = []
  let served: string[] = []
  let result = await runMutants({
    builtIns: createBuiltIns('mocha', {
      ...adapter,
      start: async context => {
        let session = await adapter.start(context)
        return {
          ...session,
          runIsolated: async plan => {
            let isolated = await session.runIsolated(plan)
            let byUnit = new Map(
              isolated.units.map(facts => [facts.unit, facts]),
            )
            for (let index of plan.units.keys()) {
              units.push(byUnit.get(index) ?? null)
            }
            return isolated
          },
          dryRun: async request => {
            let dry = await session.dryRun(request)
            served.push(...dry.served.map(file => path.relative(root, file)))
            mismatched.push(
              ...dry.mismatched.map(file => path.relative(root, file)),
            )
            return dry
          },
        }
      },
    }),
    mutantIds: [found.id],
    paths: [directory],
    concurrency: 2,
    cache: false,
    cwd: root,
  })
  return {
    verdict: result.results.find(entry => entry.mutant.id === found.id)!,
    diagnostics: result.diagnostics,
    mismatched,
    served,
    units,
  }
}

/**
 * Starts a session on a copy of the `babel` fixture and adds its sources but
 * `src/average.js` to the switched files: the test of that one starts a child
 * process, which writes to the user's cache of `@babel/register` as it does in
 * a plain run.
 *
 * @param root - Root of the copy.
 * @param options - Options of the adapter.
 * @returns The session, its work directory, and the request of an instrumented
 *   dry run of the test files of those sources.
 */
async function startBabel(
  root: string,
  options?: MochaAdapterOptions,
): Promise<{
  session: AdapterSession
  request: DryRunRequest
  workDirectory: string
  sources: string[]
}> {
  let { workDirectory, session, files } = await start(root, options)
  let sources = ['src/commonjs/scale.js', 'src/ratio.cjs', 'src/total.js'].map(
    name => path.join(root, name),
  )
  files.push(
    ...(await Promise.all(
      sources.map(async file => {
        let original = await readFile(file, 'utf8')
        return { switched: `${original}\n`, original, file }
      }),
    )),
  )
  let request = createDryRunRequest({
    files: ['scale', 'ratio', 'total'].map(name => ({
      file: path.join(root, `test/${name}.test.js`),
      project: '',
    })),
    related: sources,
  })
  return { workDirectory, session, sources, request }
}

/**
 * Lists the files under a directory with their sizes and modification times.
 *
 * @param directory - Directory to list.
 * @returns The path of each file relative to the directory, its size and its
 *   modification time, in the order of the paths.
 */
async function listFiles(
  directory: string,
): Promise<[string, number, number][]> {
  let entries = await readdir(directory, {
    withFileTypes: true,
    recursive: true,
  })
  let files = await Promise.all(
    entries
      .filter(entry => entry.isFile())
      .map(async entry => {
        let file = path.join(entry.parentPath, entry.name)
        let { mtimeMs, size } = await stat(file)
        return [path.relative(directory, file), size, mtimeMs] as [
          string,
          number,
          number,
        ]
      }),
  )
  return files.toSorted(([left], [right]) => compareCodeUnits(left, right))
}

describe('mochaAdapter', { timeout: 120_000 }, () => {
  let built = { remove: () => Promise.resolve(), path: '' }

  beforeAll(async () => {
    built = await buildPreload('mocha')
    preload.path = built.path
  }, 60_000)

  beforeEach(clearVariables)

  afterEach(cleanUp)

  afterAll(async () => {
    await built.remove()
  })

  it.runIf(typescript).each([
    ['tsx/cjs', 'src/double.ts | arithmetic-operator | value / Factor.Double'],
    [
      'a require hook of the project that compiles what it reads',
      'src/half.js | arithmetic-operator | value * 2',
    ],
    [
      "Node's type stripping",
      'src/quarter.mts | arithmetic-operator | value * 4',
    ],
  ])(
    'serves a source under %s and kills its mutant',
    async (_, description) => {
      let root = await createProject('loaders')

      let run = await runLoader(root, description)

      expect(run).toMatchObject({
        served: [description.split(' | ', 1)[0]],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.runIf(compiles)(
    'serves an ES module that tsx compiles under --import tsx and kills its mutant where Node compiles CommonJS modules beside module hooks',
    async () => {
      let root = await createProject('loaders')

      let run = await runLoader(
        root,
        'lib/eighth.mts | arithmetic-operator | value * Divisor.Eighth',
        { command: 'mocha --no-config --import=tsx test/eighth.spec.mjs' },
      )

      expect(run).toMatchObject({
        served: ['lib/eighth.mts'],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.skipIf(compiles)(
    "refuses --import tsx where Node's module hooks miss CommonJS modules",
    async () => {
      let root = await createProject('loaders')
      let workDirectory = await mkdtemp(path.join(tmpdir(), 'mootant-work-'))
      directories.push(workDirectory)

      await expect(
        mochaAdapter({ command: 'mocha --import=tsx' }).start({
          concurrency: 2,
          workDirectory,
          files: [],
          root,
        }),
      ).rejects.toThrow(
        new Error(
          `tsx cannot load modules beside mootant's module hooks on Node ${process.version}; use Node 22.22.3, 24.11.1 or a later version, with tsx 4.23.1 or later.`,
        ),
      )
    },
  )

  it.runIf(typescript)(
    'finds a source that a hook of the project compiles from a Buffer mismatched, so its mutants are not run',
    async () => {
      let root = await createProject('loaders')

      let run = await runLoader(
        root,
        'src/third.cjs | arithmetic-operator | value * 3',
      )

      expect(run).toMatchObject({
        mismatched: ['src/third.cjs'],
        served: [],
        units: [],
      })
      expect([run.verdict.status, run.verdict.message]).toStrictEqual([
        'Error',
        'The test runner loaded src/third.cjs with a text that differs from the listed one; its mutants are not run.',
      ])
      expect(
        run.diagnostics.map(diagnostic => [diagnostic.code, diagnostic.file]),
      ).toStrictEqual([['instrument-error', 'src/third.cjs']])
    },
  )

  it('gives no facts for a unit in which a hook of the project compiled a switched source from a Buffer', async () => {
    let root = await createProject('loaders')
    let { session, files, ends } = await start(root)
    let sources = ['src/half.js', 'src/third.cjs'].map(name =>
      path.join(root, name),
    )
    files.push(
      ...(await Promise.all(
        sources.map(async file => {
          let original = await readFile(file, 'utf8')
          return { switched: `${original}\n`, original, file }
        }),
      )),
    )

    let isolated = await session.runIsolated({
      units: ['half', 'third'].map(name => ({
        file: path.join(root, `test/${name}.test.js`),
        limits: { timeout: 30_000, hitLimit: 1000 },
        mutant: name,
        project: '',
      })),
    })

    expect(
      isolated.units.map(facts => [
        facts.unit,
        facts.tests.map(test => test.failed),
      ]),
    ).toStrictEqual([[0, [false, false]]])
    expect(ends.count).toBe(2)
  })

  it.runIf(typescript)(
    'serves a source to the units after a test compiled it in a child process under the hook of the project, and kills its mutant',
    async () => {
      let root = await createProject('loaders')

      let run = await runLoader(
        root,
        'src/triple.js | arithmetic-operator | value / 3',
      )

      expect(run).toMatchObject({
        served: ['src/triple.js'],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.each([
    ['transpile-only', { TS_NODE_TRANSPILE_ONLY: 'true' }],
    ['with its type check', {}],
    ['strict', { TS_NODE_PROJECT: 'tsconfig.strict.json' }],
  ])(
    'serves a TypeScript source under ts-node %s and kills its mutant',
    async (_, environment) => {
      let root = await createProject('ts-node')

      let run = await runLoader(
        root,
        'src/price.ts | arithmetic-operator | quantity / unit',
        { env: environment },
      )

      expect(run).toMatchObject({
        served: ['src/price.ts'],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.each<{
    env: Record<string, string>
    description: string
    loader: string
    error: string
  }>([
    {
      description: 'src/price.ts | object-property | ',
      loader: 'with its type check',
      error: 'error TS2741:',
      env: {},
    },
    {
      description: 'src/price.ts | array-element | [undefined]',
      env: { TS_NODE_PROJECT: 'tsconfig.strict.json' },
      error: 'error TS2322:',
      loader: 'strict',
    },
  ])(
    'runs an ill-typed mutant under ts-node $loader, which survives, where plain Mocha fails to compile it',
    async ({ description, error, env }) => {
      let root = await createProject('ts-node')
      let file = path.join(root, 'src/price.ts')

      let run = await runLoader(root, description, { env })
      await writeFile(
        file,
        applyMutant(await readFile(file, 'utf8'), run.verdict.mutant),
      )

      expect(run).toMatchObject({
        served: ['src/price.ts'],
        diagnostics: [],
        mismatched: [],
      })
      expect(run.verdict.status).toBe('Survived')
      expect(run.units.map(facts => facts?.reached)).toStrictEqual([true])
      expect(() =>
        execFileSync(
          process.execPath,
          [path.join(root, 'node_modules/mocha/bin/mocha.js')],
          {
            env: { ...process.env, ...env },
            encoding: 'utf8',
            timeout: 30_000,
            cwd: root,
          },
        ),
      ).toThrow(
        expect.objectContaining({
          stderr: expect.stringContaining(error) as unknown,
          status: 1,
        }),
      )
    },
  )

  it.runIf(babel).each([
    ['a .js file', 'src/total.js | arithmetic-operator | sum'],
    ['a .cjs file', 'src/ratio.cjs | arithmetic-operator | part * whole'],
    [
      'a .js file of a "type": "commonjs" package',
      'src/commonjs/scale.js | arithmetic-operator | value / factor',
    ],
  ])(
    'serves %s under @babel/register 8 and kills its mutant',
    async (_, description) => {
      let root = await createProject('babel')

      let run = await runLoader(root, description)

      expect(run).toMatchObject({
        served: [description.split(' | ', 1)[0]],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.runIf(babel)(
    'serves a source that @babel/register 8 prints minified in single quotes, and kills its mutant',
    async () => {
      let root = await createProject('babel')
      await writeFile(
        path.join(root, 'babel.config.json'),
        JSON.stringify({
          generatorOpts: { jsescOption: { quotes: 'single' }, minified: true },
          plugins: ['./plugins/mark.cjs'],
          sourceMaps: false,
        }),
      )

      let run = await runLoader(
        root,
        'src/total.js | arithmetic-operator | sum',
      )

      expect(run).toMatchObject({
        served: ['src/total.js'],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.runIf(babel)(
    'serves a source to the units after a test compiled it in a child process under @babel/register 8, and kills its mutant',
    async () => {
      let root = await createProject('babel')

      let run = await runLoader(
        root,
        'src/average.js | arithmetic-operator | sum',
      )

      expect(run).toMatchObject({
        served: ['src/average.js'],
        diagnostics: [],
        mismatched: [],
      })
      expect([run.verdict.status, run.verdict.cause]).toStrictEqual([
        'Killed',
        'assertion',
      ])
      expect(run.units).not.toContain(null)
    },
  )

  it.runIf(babel)(
    'keeps the compiles of @babel/register 8 in the directory of the switch plan, and the cache of a plain run as it was',
    async () => {
      vi.stubEnv('BABEL_DISABLE_CACHE', undefined)
      vi.stubEnv('BABEL_CACHE_PATH', undefined)
      let root = await createProject('babel')
      let cache = path.join(root, 'node_modules/.cache/@babel/register')
      execFileSync(
        process.execPath,
        [path.join(root, 'node_modules/mocha/bin/mocha.js')],
        { timeout: 30_000, cwd: root },
      )
      let before = await listFiles(cache)
      let { workDirectory, session, sources, request } = await startBabel(root)
      let plan = path.join(workDirectory, 'switched/babel.json')

      let dry = await session.dryRun(request)

      expect(dry).toMatchObject({ served: sources, mismatched: [] })
      expect(before).not.toStrictEqual([])
      await expect(listFiles(cache)).resolves.toStrictEqual(before)
      await expect(readdir(plan)).resolves.toContain('content-v2')
      await expect(readdir(plan)).resolves.toContain('index-v5')
    },
  )

  it.runIf(babel)(
    'keeps BABEL_DISABLE_CACHE, under which @babel/register 8 keeps no compile in the directory of the switch plan',
    async () => {
      let root = await createProject('babel')
      let { workDirectory, session, sources, request } = await startBabel(
        root,
        { env: { BABEL_DISABLE_CACHE: '1' } },
      )

      let dry = await session.dryRun(request)

      expect(dry).toMatchObject({ served: sources, mismatched: [] })
      await expect(
        readdir(path.join(workDirectory, 'switched/babel.json')),
      ).resolves.toStrictEqual([])
      expect(
        existsSync(path.join(root, 'node_modules/.cache/@babel/register')),
      ).toBe(false)
    },
  )
})
