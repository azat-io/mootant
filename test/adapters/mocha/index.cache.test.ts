import {
  appendFile,
  writeFile,
  mkdtemp,
  symlink,
  utimes,
  mkdir,
  cp,
  rm,
} from 'node:fs/promises'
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
import { setTimeout } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { RunResult } from '../../../types/run/run-result'

import { startMochaSession } from '../../../adapters/mocha/start-mocha-session'
import { getDrySnapshotPath } from '../../../core/cache/get-dry-snapshot-path'
import { readNodeRuntime } from '../../../adapters/shared/read-node-runtime'
import { meetsBabelEngines } from '../../helpers/meets-babel-engines'
import { createMochaScope } from '../../helpers/create-mocha-scope'
import { getCachePath } from '../../../core/cache/get-cache-path'
import { getMochaMajors } from '../../helpers/get-mocha-majors'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { describeMutant } from '../../helpers/describe-mutant'
import { mochaAdapter } from '../../../adapters/mocha/index'
import { buildPreload } from '../../helpers/build-preload'
import { runMutants } from '../../../core/run-mutants'

/* Cspell:words babelrc mocharc */

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/mocha/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

vi.mock(
  import('../../../adapters/mocha/start-mocha-session'),
  async importOriginal => {
    let actual = await importOriginal()
    return { startMochaSession: vi.fn(actual.startMochaSession) }
  },
)

/**
 * Copies of fixtures of the current test, which `cleanUp` removes.
 */
let { clearVariables, createProject, cleanUp } = createMochaScope()

/**
 * Major versions of Mocha of the rows that run on each, as `MOOTANT_TEST_MOCHA`
 * narrows them.
 */
let majors = getMochaMajors()

/**
 * Directory where `readNodeRuntime` below writes what the Node of this process
 * answers, removed once it has read them.
 */
let answers = await mkdtemp(path.join(tmpdir(), 'mootant-runtime-'))

/**
 * Whether the Node of this process, which runs the test processes, compiles
 * CommonJS modules through `Module.prototype._compile` beside a synchronous
 * module hook; where it does not, the adapter refuses tsx.
 */
let { compiles } = await readNodeRuntime(process.execPath, answers)
await rm(answers, { recursive: true, force: true })

/**
 * Whether `@babel/register` 8 runs on the Node of this process, which runs the
 * test processes.
 */
let babel = meetsBabelEngines()

/**
 * Verdicts of the `cache` fixture, which every run without a change gives.
 */
const VERDICTS = [
  'src/age.js | statement-removal | ; | Killed',
  'src/age.js | comparison-operator | age > 18 | Survived',
  'src/age.js | comparison-operator | age == 18 | Killed',
  'src/age.js | comparison-operator | age >= 17 | Survived',
  'src/size.js | statement-removal | ; | Killed',
  'src/size.js | arithmetic-operator | value / 2 | Killed',
  'src/size.js | number-literal | 3 | Killed',
  'src/size.js | statement-removal | ; | Killed',
  'src/size.js | comparison-operator | value >= 10 | Survived',
  'src/size.js | comparison-operator | value != 10 | Killed',
  'src/size.js | comparison-operator | value > 11 | Survived',
  "src/size.js | string-literal | '' | Killed",
  "src/size.js | string-literal | '' | Killed",
]

/**
 * Runs the mutants of a copy of a fixture with the cache, unless the options
 * turn it off, with two workers, and counts the isolated units.
 *
 * @param root - Root of the copy.
 * @param options - How the run goes.
 * @param options.command - Test command of the adapter; the test script of the
 *   copy when omitted.
 * @param options.replay - Whether the run may reuse the dry run an earlier run
 *   saved; otherwise a run with the cache removes that first, so it starts
 *   Mocha, as the rows that check the cache keys of fresh dry runs need.
 * @param options.cache - Whether the run uses the cache, which it does when
 *   omitted.
 * @param options.paths - Paths to mutate; `src` when omitted.
 * @param options.since - Revision of `--since`.
 * @returns Result of the run and the isolated units it ran.
 */
async function runCached(
  root: string,
  options: {
    replay?: boolean
    command?: string
    paths?: string[]
    cache?: boolean
    since?: string
  } = {},
): Promise<{ result: RunResult; units: number }> {
  let { replay = false, command, ...settings } = options
  if (!replay && settings.cache !== false) {
    await rm(getDrySnapshotPath(root), { force: true })
  }
  let units = 0
  let result = await runMutants({
    onProgress: event => {
      if (event.kind === 'run-start' && event.run === 'isolated') {
        units += event.units
      }
    },
    builtIns: createBuiltIns('mocha', mochaAdapter({ command })),
    paths: ['src'],
    concurrency: 2,
    cwd: root,
    ...settings,
  })
  return { result, units }
}

/**
 * Lists the files of the mutants whose verdict came from the cache, and of
 * those whose did not.
 *
 * @param result - Result of a run.
 * @returns Paths relative to the root of the cached and the run mutants.
 */
function splitCached(result: RunResult): { cached: string[]; ran: string[] } {
  return {
    cached: [
      ...new Set(
        result.results
          .filter(entry => entry.cached)
          .map(entry => entry.mutant.file),
      ),
    ],
    ran: [
      ...new Set(
        result.results
          .filter(entry => !entry.cached)
          .map(entry => entry.mutant.file),
      ),
    ],
  }
}

/**
 * Lists the replacement, the status and whether the verdict came from the cache
 * of each mutant of a file.
 *
 * @param result - Result of a run.
 * @param file - Path of the file relative to the root.
 * @returns One row per mutant of the file, in run order.
 */
function pickVerdicts(
  result: RunResult,
  file: string,
): [string, string, boolean][] {
  return result.results
    .filter(entry => entry.mutant.file === file)
    .map(entry => [entry.mutant.replacement, entry.status, entry.cached])
}

/**
 * Summarizes the verdicts of a run for comparison across runs.
 *
 * @param result - Result of a run.
 * @returns The mutant, its status, the test of the verdict and the tests that
 *   reached it, per mutant in run order.
 */
function summarizeVerdicts(result: RunResult): string[] {
  return result.results.map(entry =>
    [
      describeMutant(entry),
      entry.status,
      entry.killedBy ?? '-',
      ...entry.coveredBy,
    ].join(' | '),
  )
}

/**
 * Copies a fixture for the current test and waits past the millisecond of the
 * copy, since files modified in the millisecond a run starts count as changed
 * during it.
 *
 * @param name - Directory of the fixture under `test/fixtures/mocha`.
 * @param major - Major version of Mocha the copy gets.
 * @returns Root of the copy.
 */
async function createCacheProject(
  name: string,
  major?: 10 | 11 | 12,
): Promise<string> {
  let root = await createProject(name, major)
  await setTimeout(5)
  return root
}

/**
 * Changes a file and waits past the millisecond of the change.
 *
 * @param file - Absolute path of the file.
 * @param text - What to append, or the whole text with `replace`.
 * @param replace - Whether the text replaces what the file holds.
 */
async function changeFile(
  file: string,
  text: string,
  replace = false,
): Promise<void> {
  await (replace ? writeFile : appendFile)(file, text)
  await setTimeout(5)
}

describe('mochaAdapter', { timeout: 300_000 }, () => {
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

  it.each(majors)(
    'reuses every verdict of an unchanged project on Mocha %i and runs no unit, with the verdicts of a run without the cache',
    async major => {
      let root = await createCacheProject('cache', major)
      let first = await runCached(root)
      let second = await runCached(root)
      let fresh = await runCached(root, { cache: false })

      expect(first.result.diagnostics).toStrictEqual([])
      expect(first.result.cache).toBe(true)
      expect(splitCached(first.result)).toStrictEqual({
        ran: ['src/age.js', 'src/size.js'],
        cached: [],
      })
      expect(splitCached(second.result)).toStrictEqual({
        cached: ['src/age.js', 'src/size.js'],
        ran: [],
      })
      expect(second.units).toBe(0)
      expect(second.result.runs).toStrictEqual({ dry: 1 })
      expect(summarizeVerdicts(second.result)).toStrictEqual(
        summarizeVerdicts(fresh.result),
      )
      expect(
        fresh.result.results.map(entry =>
          [describeMutant(entry), entry.status].join(' | '),
        ),
      ).toStrictEqual(VERDICTS)
    },
  )

  it('runs every mutant again when the rc file, MOCHA_OPTIONS, a --require file or a --file changes, with the verdicts of what the tests then check', async () => {
    let root = await createCacheProject('cache')
    /**
     * Runs the copy and checks that no verdict came from the cache.
     *
     * @param verdicts - Replacement and status of each mutant of `age.js`.
     */
    async function expectRerun(verdicts: [string, string][]): Promise<void> {
      let { result } = await runCached(root)

      expect(splitCached(result)).toStrictEqual({
        ran: ['src/age.js', 'src/size.js'],
        cached: [],
      })
      expect(pickVerdicts(result, 'src/age.js')).toStrictEqual(
        verdicts.map(([replacement, status]) => [replacement, status, false]),
      )
    }
    await runCached(root)
    await changeFile(path.join(root, '.mocharc.json'), '\n')
    await expectRerun([
      [';', 'Killed'],
      ['age > 18', 'Survived'],
      ['age == 18', 'Killed'],
      ['age >= 17', 'Survived'],
    ])
    vi.stubEnv('MOCHA_OPTIONS', '--slow 100')
    await expectRerun([
      [';', 'Killed'],
      ['age > 18', 'Survived'],
      ['age == 18', 'Killed'],
      ['age >= 17', 'Survived'],
    ])
    await changeFile(
      path.join(root, 'support/limits.js'),
      'globalThis.limits.adult = 18\n',
    )
    await expectRerun([
      [';', 'Killed'],
      ['age > 18', 'Killed'],
      ['age == 18', 'Survived'],
      ['age >= 17', 'Survived'],
    ])
    await changeFile(
      path.join(root, 'support/setup.js'),
      'globalThis.limits.child = 17\n',
    )
    await expectRerun([
      [';', 'Killed'],
      ['age > 18', 'Killed'],
      ['age == 18', 'Survived'],
      ['age >= 17', 'Killed'],
    ])
    let again = await runCached(root)

    expect(splitCached(again.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
    expect(again.units).toBe(0)
  })

  it('runs the mutants of a changed source again, and the units of the test files that load it', async () => {
    let root = await createCacheProject('cache')
    await runCached(root)
    await changeFile(path.join(root, 'src/age.js'), '// changed\n')
    let { result } = await runCached(root)
    let size = result.results.filter(
      entry => entry.mutant.file === 'src/size.js',
    )
    let survivors = size.filter(entry => entry.status === 'Survived')
    let kills = size.filter(
      entry => entry.killedIn?.endsWith('size.test.js') === true,
    )

    expect(
      result.results
        .filter(entry => entry.mutant.file === 'src/age.js')
        .some(entry => entry.cached),
    ).toBe(false)
    expect(survivors.length).toBeGreaterThan(0)
    expect(kills.length).toBeGreaterThan(0)
    /**
     * The other test file of `size.js` never loads `age.js`, so its units keep
     * their verdicts and only the unit of `age.test.js` runs.
     */
    expect(survivors.every(entry => !entry.cached && entry.tries === 1)).toBe(
      true,
    )
    expect(kills.every(entry => entry.cached)).toBe(true)
  })

  it('runs only the units of a changed test file again', async () => {
    let root = await createCacheProject('cache')
    let first = await runCached(root)
    await changeFile(path.join(root, 'test/size.test.js'), '// changed\n')
    let second = await runCached(root)
    let survivors = second.result.results.filter(
      entry =>
        entry.mutant.file === 'src/size.js' && entry.status === 'Survived',
    )

    expect(summarizeVerdicts(second.result)).toStrictEqual(
      summarizeVerdicts(first.result),
    )
    expect(survivors.length).toBeGreaterThan(0)
    for (let survivor of survivors) {
      expect(survivor).toMatchObject({ cached: false, tries: 1 })
    }
    expect(pickVerdicts(second.result, 'src/age.js')).toStrictEqual([
      [';', 'Killed', true],
      ['age > 18', 'Survived', true],
      ['age == 18', 'Killed', true],
      ['age >= 17', 'Survived', true],
    ])
    expect(second.units).toBeGreaterThan(0)
    expect(second.units).toBeLessThan(first.units)
  })

  it.runIf(babel).each([
    ['the rc file requires it', '@babel/register'],
    [
      'a setup file lists the variables right before it requires it, so the variable that marks the worker is read during that listing',
      './test/setup.cjs',
    ],
  ])(
    "stores no verdict of the test files whose units compile through @babel/register 8 when %s, since its worker thread loads Babel's config and plugins where mootant does not see them, so every later run, after a change to a plugin too, runs every mutant again without a replay",
    async (_, required) => {
      let root = await createCacheProject('babel')
      await writeFile(
        path.join(root, 'test/setup.cjs'),
        "'use strict'\n\nObject.keys(process.env)\nrequire('@babel/register')\n",
      )
      await changeFile(
        path.join(root, '.mocharc.json'),
        JSON.stringify({ spec: 'test/*.test.js', require: required }),
        true,
      )
      let options = {
        paths: ['src/commonjs/scale.js', 'src/total.js'],
        replay: true,
      }
      let first = await runCached(root, options)
      let again = await runCached(root, options)
      await changeFile(path.join(root, 'plugins/mark.cjs'), '// changed\n')
      let plugin = await runCached(root, options)

      expect(first.result.diagnostics).toStrictEqual([])
      for (let { result, units } of [again, plugin]) {
        expect(splitCached(result)).toStrictEqual({
          ran: ['src/commonjs/scale.js', 'src/total.js'],
          cached: [],
        })
        expect(result.runs.dry).toBe(1)
        expect(units).toBe(first.units)
      }
    },
  )

  it.runIf(compiles)(
    'runs the mutants of an ES module that tsx compiles under --import tsx again when a tsconfig file that the root one extends changes',
    async () => {
      let root = await createCacheProject('loaders')
      let options = {
        command: 'mocha --no-config --import=tsx test/eighth.spec.mjs',
        paths: ['lib'],
      }
      await writeFile(
        path.join(root, 'tsconfig.json'),
        '{ "extends": "./config/base.json" }\n',
      )
      await mkdir(path.join(root, 'config'))
      await changeFile(
        path.join(root, 'config/base.json'),
        '{ "compilerOptions": { "target": "es2022" } }\n',
        true,
      )
      let first = await runCached(root, options)
      await changeFile(
        path.join(root, 'config/base.json'),
        '{ "compilerOptions": { "target": "es2023" } }\n',
        true,
      )
      let changed = await runCached(root, options)
      let again = await runCached(root, options)

      expect(first.result.diagnostics).toStrictEqual([])
      expect(splitCached(changed.result)).toStrictEqual({
        ran: ['lib/eighth.mts'],
        cached: [],
      })
      expect(summarizeVerdicts(changed.result)).toStrictEqual(
        summarizeVerdicts(first.result),
      )
      expect(splitCached(again.result)).toStrictEqual({
        cached: ['lib/eighth.mts'],
        ran: [],
      })
    },
  )

  it.each(majors)(
    'runs the mutants again once an rc file appears in the parent directory of a root without one, where Mocha %i finds it, and replays no saved dry run then',
    async major => {
      let copy = await createCacheProject('nested', major)
      let root = path.join(copy, 'app')
      let first = await runCached(root, { replay: true })
      let replayed = await runCached(root, { replay: true })

      expect(first.result.diagnostics).toStrictEqual([])
      expect(replayed.result.runs).toStrictEqual({})
      expect(pickVerdicts(replayed.result, 'src/age.js')).toStrictEqual([
        [';', 'Killed', true],
        ['age > 18', 'Killed', true],
        ['age == 18', 'Killed', true],
        ['age >= 17', 'Survived', true],
      ])

      await changeFile(
        path.join(copy, '.mocharc.json'),
        '{ "grep": "of 30" }\n',
        true,
      )
      let changed = await runCached(root, { replay: true })

      expect(changed.result.runs.dry).toBe(1)
      expect(pickVerdicts(changed.result, 'src/age.js')).toStrictEqual([
        [';', 'Killed', false],
        ['age > 18', 'Survived', false],
        ['age == 18', 'Killed', false],
        ['age >= 17', 'Survived', false],
      ])
    },
  )

  it('runs the mutants again once a pnpm that reads no shell setting in .npmrc installs node_modules where packageManager names no version, with the verdicts of a run without the cache', async () => {
    let root = await createCacheProject('glob')
    let modules = path.join(root, 'node_modules', '.modules.yaml')
    await writeFile(
      path.join(root, 'pnpm-lock.yaml'),
      "lockfileVersion: '9.0'\n",
    )
    await writeFile(path.join(root, '.npmrc'), 'shell-emulator=true\n')
    await changeFile(
      modules,
      '{\n  "layoutVersion": 5,\n  "packageManager": "pnpm@10.34.9"\n}\n',
      true,
    )
    let first = await runCached(root, { replay: true })
    let replayed = await runCached(root, { replay: true })

    expect(first.result.diagnostics).toStrictEqual([])
    expect(replayed.result.runs).toStrictEqual({})
    expect(pickVerdicts(replayed.result, 'src/value.js')).toStrictEqual([
      [';', 'Killed', true],
      ['2', 'Killed', true],
    ])

    await changeFile(
      modules,
      '{\n  "layoutVersion": 5,\n  "packageManager": "pnpm@12.26.0"\n}\n',
      true,
    )
    let changed = await runCached(root, { replay: true })
    let fresh = await runCached(root, { cache: false })

    expect(changed.result.runs.dry).toBe(1)
    expect(pickVerdicts(changed.result, 'src/value.js')).toStrictEqual([
      [';', 'Killed', false],
      ['2', 'Survived', false],
    ])
    expect(summarizeVerdicts(changed.result)).toStrictEqual(
      summarizeVerdicts(fresh.result),
    )
  })

  it("runs every mutant again when the units' Node flags change, those of the command and those Mocha moves", async () => {
    let root = await createCacheProject('cache')
    let command = 'node node_modules/mocha/bin/mocha.js'
    await runCached(root, { command })
    let flagged = await runCached(root, {
      command: 'node --no-deprecation node_modules/mocha/bin/mocha.js',
    })
    let moved = await runCached(root, {
      command:
        'node --no-deprecation node_modules/mocha/bin/mocha.js --node-option=no-warnings',
    })
    let again = await runCached(root, {
      command:
        'node --no-deprecation node_modules/mocha/bin/mocha.js --node-option=no-warnings',
    })

    expect(splitCached(flagged.result)).toStrictEqual({
      ran: ['src/age.js', 'src/size.js'],
      cached: [],
    })
    expect(splitCached(moved.result)).toStrictEqual({
      ran: ['src/age.js', 'src/size.js'],
      cached: [],
    })
    expect(splitCached(again.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
  })

  it('runs every mutant again when an env file that a Node flag of the units names changes, which Node reads before any module of the unit loads, with the verdicts of the value it then sets', async () => {
    let root = await createCacheProject('cache')
    let command = 'mocha --node-option=env-file=support/test.env'
    let file = path.join(root, 'support/test.env')
    await changeFile(file, 'CACHE_SIZE=30\n', true)
    await runCached(root, { command })
    let again = await runCached(root, { command })
    await changeFile(file, 'CACHE_SIZE=11\n', true)
    let changed = await runCached(root, { command })

    expect(splitCached(again.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
    expect(splitCached(changed.result)).toStrictEqual({
      ran: ['src/age.js', 'src/size.js'],
      cached: [],
    })
    expect(pickVerdicts(changed.result, 'src/size.js')).toStrictEqual([
      [';', 'Killed', false],
      ['value / 2', 'Killed', false],
      ['3', 'Killed', false],
      [';', 'Killed', false],
      ['value >= 10', 'Survived', false],
      ['value != 10', 'Killed', false],
      ['value > 11', 'Killed', false],
      ["''", 'Killed', false],
      ["''", 'Killed', false],
    ])
  })

  it.each(
    majors.flatMap(major => [
      {
        command: 'mocha --node-option env-file=strict.env early/early.test.js',
        major,
      },
      {
        command:
          'node --env-file=strict.env node_modules/mocha/bin/mocha.js early/early.test.js',
        major,
      },
    ]),
  )(
    'gives the verdicts of a run without the cache after a file changes that the module of the NODE_OPTIONS of an env file reads, on Mocha $major: $command',
    async ({ command, major }) => {
      let root = await createCacheProject('spawn', major)
      let first = await runCached(root, { command })
      await changeFile(path.join(root, 'data/early.txt'), 'lax\n', true)
      let changed = await runCached(root, { command })
      let fresh = await runCached(root, { cache: false, command })

      expect(first.result.diagnostics).toStrictEqual([])
      expect(pickVerdicts(first.result, 'src/early.js')).toStrictEqual([
        [';', 'Killed', false],
        ['value >= 10', 'Killed', false],
        ['value != 10', 'Survived', false],
        ['value > 11', 'Survived', false],
        ["''", 'Killed', false],
        ["''", 'Killed', false],
      ])
      expect(pickVerdicts(changed.result, 'src/early.js')).toStrictEqual([
        [';', 'Killed', false],
        ['value >= 10', 'Survived', false],
        ['value != 10', 'Survived', false],
        ['value > 11', 'Survived', false],
        ["''", 'Killed', false],
        ["''", 'NoCoverage', false],
      ])
      expect(summarizeVerdicts(changed.result)).toStrictEqual(
        summarizeVerdicts(fresh.result),
      )
    },
  )

  it('runs every mutant again when another version of Mocha is installed under the same name, in a copy of the project that has its cache', async () => {
    let root = await createCacheProject('cache', 12)
    let first = await runCached(root)
    /**
     * Copies the fixture with the cache of the first run: Node keeps where a
     * request resolved for the life of its process, so this process sees
     * another Mocha only under another root.
     *
     * @param major - Major version of Mocha of the copy.
     * @returns Root of the copy.
     */
    async function copyProject(major: 11 | 12): Promise<string> {
      let copy = await createCacheProject('cache', major)
      await mkdir(path.dirname(getCachePath(copy)), { recursive: true })
      await cp(getCachePath(root), getCachePath(copy))
      return copy
    }
    let same = await runCached(await copyProject(12))
    let other = await copyProject(11)
    let second = await runCached(other)
    let again = await runCached(other)

    expect(splitCached(same.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
    expect([
      first.result.runnerVersion,
      second.result.runnerVersion,
    ]).toStrictEqual([
      expect.stringMatching(/^12\./u),
      expect.stringMatching(/^11\./u),
    ])
    expect(splitCached(second.result)).toStrictEqual({
      ran: ['src/age.js', 'src/size.js'],
      cached: [],
    })
    expect(
      second.result.results.map(entry =>
        [describeMutant(entry), entry.status].join(' | '),
      ),
    ).toStrictEqual(VERDICTS)
    expect(splitCached(again.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
  })

  it('keeps every verdict when a variable no code reads changes, and runs the units of the test file that reads a changed variable by name again', async () => {
    let root = await createCacheProject('cache')
    vi.stubEnv('CACHE_UNREAD', 'a')
    vi.stubEnv('CACHE_SIZE', '20')
    let first = await runCached(root)
    vi.stubEnv('CACHE_UNREAD', 'b')
    let unread = await runCached(root)

    expect(first.result.diagnostics).toStrictEqual([])
    expect(splitCached(unread.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
    expect(unread.units).toBe(0)

    vi.stubEnv('CACHE_SIZE', '11')
    let read = await runCached(root)

    expect(pickVerdicts(read.result, 'src/age.js')).toStrictEqual([
      [';', 'Killed', true],
      ['age > 18', 'Survived', true],
      ['age == 18', 'Killed', true],
      ['age >= 17', 'Survived', true],
    ])
    expect(pickVerdicts(read.result, 'src/size.js')).toStrictEqual([
      [';', 'Killed', false],
      ['value / 2', 'Killed', false],
      ['3', 'Killed', false],
      [';', 'Killed', false],
      ['value >= 10', 'Survived', false],
      ['value != 10', 'Killed', false],
      ['value > 11', 'Killed', false],
      ["''", 'Killed', false],
      ["''", 'Killed', true],
    ])
    expect(read.units).toBeLessThan(first.units)
  })

  it.each(majors)(
    'gives the verdicts of a run without the cache after a variable that a timer reads after the end of Mocha %i changes, either way',
    async major => {
      /**
       * Runs the mutants of `value.js` in a copy with LATE_FAIL set.
       *
       * @param root - Root of the copy.
       * @param value - Value of LATE_FAIL.
       * @param cache - Whether the run uses the cache.
       * @returns Replacement and status of each mutant, and whether the verdict
       *   came from the cache.
       */
      async function runLate(
        root: string,
        value: string,
        cache = true,
      ): Promise<[string, string, boolean][]> {
        vi.stubEnv('LATE_FAIL', value)
        let { result } = await runCached(root, {
          paths: ['src/value.js'],
          cache,
        })
        return pickVerdicts(result, 'src/value.js')
      }
      let failing = await createCacheProject('late', major)
      let passing = await createCacheProject('late', major)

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
          ['Killed', 'Killed'],
          ['Killed', 'Survived'],
          ['Killed', 'Survived'],
          ['Killed', 'Survived'],
          ['Killed', 'Killed'],
          ['Killed', 'Killed'],
        ].map(statuses => [
          [';', statuses[0], false],
          ['2', statuses[1], false],
        ]),
      )
    },
  )

  it('gives the verdicts of a run without the cache after a file that a timer reads after the end of Mocha changes', async () => {
    let root = await createCacheProject('late')
    let paths = ['src/other.js']
    let on = await runCached(root, { paths })
    await changeFile(path.join(root, 'data/flag.txt'), 'off\n', true)
    let off = await runCached(root, { paths })
    let fresh = await runCached(root, { cache: false, paths })

    expect(
      [on, off, fresh].map(({ result }) =>
        pickVerdicts(result, 'src/other.js'),
      ),
    ).toStrictEqual([
      [
        [';', 'Killed', false],
        ['2', 'Killed', false],
      ],
      [
        [';', 'Killed', false],
        ['2', 'Survived', false],
      ],
      [
        [';', 'Killed', false],
        ['2', 'Survived', false],
      ],
    ])
  })

  it('gives the verdicts of a run without the cache after a mutant removes a file that its unit read', async () => {
    let root = await createCacheProject('removal')
    let options = {
      command: 'mocha test/flag.test.js',
      paths: ['src/enabled.js'],
    }
    let first = await runCached(root, options)
    let second = await runCached(root, options)
    let fresh = await runCached(root, { ...options, cache: false })

    expect(first.result.diagnostics).toStrictEqual([])
    expect(
      [first, second, fresh].map(({ result }) =>
        pickVerdicts(result, 'src/enabled.js'),
      ),
    ).toStrictEqual([
      [
        [';', 'Killed', false],
        ['true', 'Survived', false],
      ],
      [
        [';', 'Killed', true],
        ['true', 'Killed', false],
      ],
      [
        [';', 'Killed', false],
        ['true', 'Killed', false],
      ],
    ])
  })

  it('gives the verdicts of a run without the cache after a mutant removes the target of a link that its unit read', async () => {
    let root = await createCacheProject('removal')
    let aliases = path.join(root, 'aliases')
    let past = new Date(Date.now() - 10_000_000)
    /**
     * Made here, since cp would copy a link of the fixture as an absolute one,
     * in a directory set into the past, whose time then counts nothing.
     */
    await mkdir(aliases)
    await symlink('../data/flag.txt', path.join(aliases, 'flag.txt'))
    await utimes(aliases, past, past)
    await setTimeout(5)
    let options = {
      command: 'mocha test/alias.test.js',
      paths: ['src/enabled.js'],
    }
    let first = await runCached(root, options)
    let second = await runCached(root, options)
    let fresh = await runCached(root, { ...options, cache: false })

    expect(first.result.diagnostics).toStrictEqual([])
    expect(
      [first, second, fresh].map(({ result }) =>
        pickVerdicts(result, 'src/enabled.js'),
      ),
    ).toStrictEqual([
      [
        [';', 'Killed', false],
        ['true', 'Survived', false],
      ],
      [
        [';', 'Killed', true],
        ['true', 'Killed', false],
      ],
      [
        [';', 'Killed', false],
        ['true', 'Killed', false],
      ],
    ])
  })

  it('reuses every verdict of a test that writes and removes a file in the root, beside the missing rc files that Mocha would read', async () => {
    let root = await createCacheProject('removal')
    let paths = ['src/name.js']
    let first = await runCached(root, { paths })
    let second = await runCached(root, { paths })

    expect(first.result.diagnostics).toStrictEqual([])
    expect(splitCached(second.result)).toStrictEqual({
      cached: ['src/name.js'],
      ran: [],
    })
    expect(second.units).toBe(0)
  })

  it.each(majors)(
    'gives the verdicts of a run without the cache after a CI run id changes that code reads right after it lists the variables after the end of Mocha %i, where the process ends at once: at an error in a timer, or under --exit',
    async major => {
      let root = await createCacheProject('ci-run', major)
      /**
       * Runs the mutants of `enabled.js` with GITHUB_SHA set.
       *
       * @param command - Test command of the adapter.
       * @param sha - Value of GITHUB_SHA.
       * @param cache - Whether the run uses the cache.
       * @returns Replacement and status of each mutant, and whether the verdict
       *   came from the cache.
       */
      async function runSha(
        command: string,
        sha: string,
        cache = true,
      ): Promise<[string, string, boolean][]> {
        vi.stubEnv('GITHUB_SHA', sha)
        let { result } = await runCached(root, {
          paths: ['src/enabled.js'],
          command,
          cache,
        })
        return pickVerdicts(result, 'src/enabled.js')
      }
      let timer = 'mocha test/timer.test.js'
      let exit = 'mocha --exit test/exit.test.js'

      let runs = [
        await runSha(timer, 'A'),
        await runSha(timer, 'B'),
        await runSha(timer, 'B', false),
        await runSha(exit, 'A'),
        await runSha(exit, 'B'),
        await runSha(exit, 'B', false),
      ]

      expect(runs).toStrictEqual(
        [
          [false, 'Killed'],
          [true, 'Survived'],
          [false, 'Survived'],
          [false, 'Survived'],
          [true, 'Killed'],
          [false, 'Killed'],
        ].map(([cached, status]) => [
          [';', 'Killed', cached],
          ['true', status, false],
        ]),
      )
    },
  )

  it.each(majors)(
    'keeps every verdict of a run from another terminal or shell, which Mocha %i reads the variables of as it starts',
    async major => {
      let root = await createCacheProject('cache', major)
      vi.stubEnv('TERM_PROGRAM', 'Apple_Terminal')
      vi.stubEnv('SHELL', '/bin/zsh')
      vi.stubEnv('_', '/usr/local/bin/mootant')
      let first = await runCached(root)
      vi.stubEnv('TERM_PROGRAM', 'Hyper')
      vi.stubEnv('SHELL', '/bin/bash')
      vi.stubEnv('_', '/usr/bin/env')
      let second = await runCached(root)

      expect(first.result.diagnostics).toStrictEqual([])
      expect(splitCached(second.result)).toStrictEqual({
        cached: ['src/age.js', 'src/size.js'],
        ran: [],
      })
      expect(second.units).toBe(0)
    },
  )

  it('runs with --since only the mutants on the lines changed since a revision, with the tests, verdicts and cache entries of a run of every mutant', async () => {
    let root = await createCacheProject('cache')
    /**
     * Runs git in the copy as a fixed author, without signing.
     *
     * @param gitArguments - Arguments after `git`.
     * @returns Standard output.
     */
    function git(...gitArguments: string[]): string {
      return execFileSync(
        'git',
        [
          '-c',
          'user.name=Mootant',
          '-c',
          'user.email=mootant@example.com',
          '-c',
          'commit.gpgSign=false',
          ...gitArguments,
        ],
        { encoding: 'utf8', cwd: root },
      )
    }
    await writeFile(path.join(root, '.gitignore'), 'node_modules\n')
    git('init', '--quiet', '--initial-branch=main')
    git('add', '--all')
    git('commit', '--quiet', '--message', 'Add the project')
    await changeFile(
      path.join(root, 'src/size.js'),
      "'use strict'\n\nmodule.exports.double = function double(value) {\n  return 2 * value\n}\n\nmodule.exports.label = function label(value) {\n  return value > 10 ? 'big' : 'small'\n}\n",
      true,
    )
    let full = await runCached(root)
    let since = await runCached(root, { since: 'main' })
    let changed = new Set(since.result.results.map(entry => entry.mutant.id))

    expect(since.result.since).toStrictEqual({
      base: git('rev-parse', 'HEAD').trim(),
      ref: 'main',
    })
    expect(
      since.result.results.map(entry =>
        [describeMutant(entry), entry.status, entry.cached].join(' | '),
      ),
    ).toStrictEqual([
      'src/size.js | statement-removal | ; | Killed | true',
      'src/size.js | arithmetic-operator | 2 / value | Killed | true',
      'src/size.js | number-literal | 3 | Killed | true',
    ])
    expect(summarizeVerdicts(since.result)).toStrictEqual(
      summarizeVerdicts(full.result).filter((_, index) =>
        changed.has(full.result.results[index]!.mutant.id),
      ),
    )
    expect(since.result.tests.map(test => test.id)).toStrictEqual(
      full.result.tests.map(test => test.id),
    )
    expect(since.units).toBe(0)
  })

  it('replays the saved dry run without Mocha while nothing changed, and starts Mocha again once a file of the project that no test reads changes, which keeps every verdict', async () => {
    let root = await createCacheProject('cache')
    let first = await runCached(root, { replay: true })
    let started = vi.mocked(startMochaSession).mock.calls.length
    let replayed = await runCached(root, { replay: true })

    expect(first.result.runs.dry).toBe(1)
    expect(replayed.result.runs).toStrictEqual({})
    expect(vi.mocked(startMochaSession).mock.calls).toHaveLength(started)
    expect(splitCached(replayed.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
    expect(summarizeVerdicts(replayed.result)).toStrictEqual(
      summarizeVerdicts(first.result),
    )

    await changeFile(
      path.join(root, 'readme.md'),
      'Other notes, which no test reads either.\n',
      true,
    )
    let changed = await runCached(root, { replay: true })

    expect(changed.result.runs).toStrictEqual({ dry: 1 })
    expect(vi.mocked(startMochaSession).mock.calls).toHaveLength(started + 1)
    expect(splitCached(changed.result)).toStrictEqual({
      cached: ['src/age.js', 'src/size.js'],
      ran: [],
    })
  })
})
