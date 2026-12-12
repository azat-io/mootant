import { readFile, readdir, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type * as ForksPool from '../../../adapters/vitest/create-forks-pool'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { readPreforkSwitch } from '../../../adapters/shared/read-prefork-switch'
import { createForksPool } from '../../../adapters/vitest/create-forks-pool'
import { runReferenceMutants } from '../../helpers/run-reference-mutants'
import { compareCodeUnits } from '../../../core/compare-code-units'
import { classifyVerdict } from '../../helpers/classify-verdict'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { shortenDryRuns } from '../../helpers/shorten-dry-runs'
import { vitestAdapter } from '../../../adapters/vitest/index'
import { describeMutant } from '../../helpers/describe-mutant'
import { listMutants } from '../../../core/list-mutants'
import { runMutants } from '../../../core/run-mutants'

/**
 * Root of the fixture project: one source file and one test file per risk of
 * the batch path; projects in subdirectories hold risks that need a project of
 * their own.
 */
vi.mock(import('../../../adapters/shared/read-prefork-switch'), () => ({
  readPreforkSwitch: vi.fn(() => true),
}))

vi.mock(
  import('../../../adapters/vitest/create-forks-pool'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createForksPool: vi.fn(actual.createForksPool) }
  },
)

let equivalenceRoot = path.resolve(
  import.meta.dirname,
  '../../fixtures/equivalence',
)

/**
 * Source files of the fixture project.
 */
let sources = [
  'src/around.ts',
  'src/clamp.ts',
  'src/collect.ts',
  'src/counter.ts',
  'src/lazy.ts',
  'src/ready.ts',
  'src/slug.ts',
  'src/threshold.ts',
  'src/tick.ts',
]

/**
 * Verdict of one mutant in each mode, reduced by `classifyVerdict`.
 */
interface Row {
  /**
   * Verdict of the mutant applied by hand.
   */
  reference: string

  /**
   * Verdict of the default run, where every mutant runs isolated.
   */
  isolated: string

  /**
   * File, mutator and replacement of the mutant.
   */
  mutant: string

  /**
   * Verdict of the `--fast` run.
   */
  fast: string
}

/**
 * Runs the mutants of a fixture project in the default mode, in fast mode, and
 * by hand.
 *
 * @param directory - Root of the fixture project.
 * @param files - Source files the untouched copy relates its tests to.
 * @param options - What the runs test and how the reference runs.
 * @param options.separate - Whether the reference runs every copy in its own
 *   Vitest run and counts every error of that run, teardown included.
 * @param options.config - Text of the Vitest configuration of the shared
 *   reference run, for a project that needs a plugin.
 * @param options.hangs - Tells the mutants a plain run never finishes with,
 *   such as a synchronous endless loop; the reference leaves them out as
 *   `hangs`.
 * @param options.paths - Paths whose mutants the runs test, `src` by default.
 * @returns Both runs, whether the untouched copy passed, and a row per mutant.
 */
async function runAllPaths(
  directory: string,
  files: string[],
  options: {
    hangs?(result: MutantResult): boolean
    separate?: boolean
    paths?: string[]
    config?: string
  } = {},
): Promise<{
  isolated: Awaited<ReturnType<typeof runMutants>>
  fast: Awaited<ReturnType<typeof runMutants>>
  original: boolean
  rows: Row[]
}> {
  let {
    hangs = () => false,
    separate = false,
    paths = ['src'],
    config,
  } = options
  let builtIns = createBuiltIns('vitest', vitestAdapter())
  let isolated = await runMutants({
    cwd: directory,
    concurrency: 2,
    cache: false,
    builtIns,
    paths,
  })
  let fast = await runMutants({
    cwd: directory,
    concurrency: 2,
    cache: false,
    fast: true,
    builtIns,
    paths,
  })
  let reference = await runReferenceMutants(
    directory,
    isolated.results
      .filter(result => !hangs(result))
      .map(result => result.mutant),
    { sources: files, separate, config },
  )
  let fastById = new Map(fast.results.map(result => [result.mutant.id, result]))
  return {
    rows: isolated.results.map(result => ({
      reference: describeReference(
        hangs(result) ? null : reference.killed.get(result.mutant.id)!,
      ),
      fast: classifyVerdict(fastById.get(result.mutant.id)!),
      isolated: classifyVerdict(result),
      mutant: describeMutant(result),
    })),
    original: reference.original,
    isolated,
    fast,
  }
}

/**
 * Expects the default run, the `--fast` run and the reference to agree on every
 * mutant. No fixture mutant times out in a plain run, so no Timeout verdict is
 * excepted: every mutant is Killed or Survived in both modes, as by hand.
 *
 * @param rows - Verdicts per mutant.
 */
function expectAgreement(rows: Row[]): void {
  expect(rows).toStrictEqual(
    rows.map(row => ({
      ...row,
      isolated: row.reference,
      fast: row.reference,
    })),
  )
  expect(new Set(rows.map(row => row.reference))).toStrictEqual(
    new Set(['survived', 'killed']),
  )
}

/**
 * Lists what decided each mutant of a run: its description, status and cause,
 * the test and test file of its verdict, its path and how many units ran it.
 *
 * @param result - Result of a run.
 * @returns One row per mutant, in run order.
 */
function listVerdicts(
  result: Awaited<ReturnType<typeof runMutants>>,
): unknown[][] {
  return result.results.map(entry => [
    describeMutant(entry),
    entry.status,
    entry.cause,
    entry.killedBy,
    entry.killedIn,
    entry.path,
    entry.tries,
  ])
}

/**
 * Lists the files with a mutant the reference kills.
 *
 * @param rows - Verdicts per mutant.
 * @returns Paths of the files.
 */
function getKilledFiles(rows: Row[]): Set<string> {
  return new Set(
    rows
      .filter(row => row.reference === 'killed')
      .map(row => row.mutant.split(' | ', 1)[0]!),
  )
}

/**
 * Names the verdict of the reference.
 *
 * @param killed - Whether the copy failed, or null when it was left out.
 * @returns `killed`, `survived` or `hangs`.
 */
function describeReference(killed: boolean | null): string {
  if (killed === null) {
    return 'hangs'
  }
  return killed ? 'killed' : 'survived'
}

/**
 * Names a diagnostic by its code and place.
 *
 * @param diagnostic - Diagnostic of a run.
 * @returns Code, file and line of the diagnostic.
 */
function describeDiagnostic(diagnostic: Diagnostic): string {
  return [diagnostic.code, diagnostic.file, diagnostic.line].join(' | ')
}

describe('vitestAdapter', () => {
  it('agrees with mutants applied by hand in the default and fast modes', async () => {
    let { original, isolated, fast, rows } = await runAllPaths(
      equivalenceRoot,
      sources,
    )

    expect(original).toBe(true)
    /**
     * Counting and collecting tests fail when each test runs twice, so in fast
     * mode their files are unrepeatable: a plain run of Vitest passes them. The
     * default mode tries each test once.
     */
    expect(fast.diagnostics.map(describeDiagnostic)).toStrictEqual([
      'unrepeatable-test | test/collect.test.ts | 11',
      'unrepeatable-test | test/collect.test.ts | 15',
      'unrepeatable-test | test/counter.test.ts | 5',
      'unrepeatable-test | test/counter.test.ts | 9',
      'unrepeatable-test | test/tick.test.ts | 5',
    ])
    expect(isolated.diagnostics).toStrictEqual([])
    expect(isolated.mode).toBe('isolated')
    expect(fast.mode).toBe('fast')
    expect(isolated.results.map(result => result.mutant.id)).toStrictEqual(
      fast.results.map(result => result.mutant.id),
    )
    expect(isolated.results.every(result => result.path !== 'batch')).toBe(true)
    expect(isolated.runs).toStrictEqual({ isolated: 2, dry: 1 })

    expectAgreement(rows)
    expect(
      rows.filter(row =>
        [
          /**
           * A later test sees the state the mutant left, never reaching it.
           */
          'src/counter.ts | assignment-operator | count -= 1',
          /**
           * The test passes on its retry, as in a plain run.
           */
          'src/threshold.ts | number-literal | 2',
          /**
           * The control try before it left the flag set.
           */
          'src/ready.ts | statement-removal | ;',
          /**
           * The afterAll assertion fails after every test passed.
           */
          'src/collect.ts | number-literal | 4',
          /**
           * An aroundEach teardown assertion fails after the try.
           */
          'src/around.ts | number-literal | 3',
          /**
           * Only the try that builds the table reaches the mutant.
           */
          'src/lazy.ts | number-literal | 3',
          /**
           * The test repeats itself with Vitest's own `repeats`.
           */
          'src/tick.ts | number-literal | 1',
          'src/tick.ts | number-literal | 2',
        ].includes(row.mutant),
      ),
    ).toHaveLength(8)
    expect(
      fast.results
        .filter(result => result.status === 'Survived')
        .every(result => result.path === 'isolated'),
    ).toBe(true)
  }, 60_000)

  it('keeps a mutant that only a stale value kills alive by default, and documents the heuristic kill of fast mode', async () => {
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'stale'),
      ['src/read.ts'],
    )
    /**
     * Without its reset the function returns what the last call left: 0 on a
     * fresh module, as by hand, but 1 after a control try of a batch run.
     */
    let stale = 'src/read.ts | statement-removal | ;'

    expect(original).toBe(true)
    expect(rows.map(row => row.isolated)).toStrictEqual(
      rows.map(row => row.reference),
    )
    expect(rows.find(row => row.mutant === stale)).toStrictEqual({
      reference: 'survived',
      isolated: 'survived',
      fast: 'killed',
      mutant: stale,
    })
    expect(
      rows
        .filter(row => row.mutant !== stale)
        .every(row => row.fast === row.reference),
    ).toBe(true)
    let heuristic = fast.results.find(
      result => describeMutant(result) === stale,
    )!

    expect(heuristic).toMatchObject({ status: 'Killed', path: 'batch' })
    expect(
      isolated.results.find(result => describeMutant(result) === stale),
    ).toMatchObject({ isolatedBecause: null, status: 'Survived' })
  }, 60_000)

  it('lets the tests decide mutants that only make code hotter, as a plain run does', async () => {
    /**
     * Without the memo, the test evaluates mutant sites about two million times
     * in a few milliseconds: over the hit limit of its unit, though a plain run
     * passes it in time.
     */
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'hot'),
      ['src/fib.ts'],
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(
      rows.filter(row => row.reference === 'survived').map(row => row.mutant),
    ).toStrictEqual([
      'src/fib.ts | condition | false',
      'src/fib.ts | statement-removal | ;',
    ])
    expect(isolated.runs).toStrictEqual({ isolated: 2, dry: 1 })
    expect(fast.runs).toStrictEqual({ isolated: 2, batch: 1, dry: 1 })
    /**
     * In fast mode the missing check goes over the limit of its batch try too,
     * while the missing store runs isolated from the start, as the second dry
     * try finds the memo the first one filled.
     */
    expect(
      fast.results
        .filter(result => result.status === 'Survived')
        .map(result => [describeMutant(result), result.isolatedBecause]),
    ).toStrictEqual([
      ['src/fib.ts | condition | false', 'doubtful'],
      ['src/fib.ts | statement-removal | ;', 'first-reach'],
    ])
  }, 60_000)

  it('lets the tests decide mutants that only make a test slower, as a plain run does', async () => {
    /**
     * Without the quick path the first test waits a second: over twice its own
     * time limit, but within the time limit of its whole test file, which an
     * isolated unit has. The confirmation of its batch try gets twice that.
     */
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'wait'),
      ['src/settle.ts'],
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(fast.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(fast.runs.confirmation).toBe(1)
    expect(
      fast.results
        .filter(result => result.mutant.replacement === 'false')
        .map(result => [describeMutant(result), result.isolatedBecause]),
    ).toStrictEqual([['src/settle.ts | condition | false', 'batch-survivor']])
  }, 60_000)

  it('counts errors of worker-scoped fixture cleanup against the mutant', async () => {
    /**
     * Only the cleanup of a worker-scoped fixture, after the test file ran,
     * sees the mutants of `release`. The fixture holds a fixed port until then,
     * so a unit that started before the worker of the unit before it was gone
     * would fail to listen.
     */
    let { original, isolated, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'teardown'),
      ['src/pool.ts'],
      { separate: true },
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(
      isolated.results.find(
        result =>
          describeMutant(result) ===
          'src/pool.ts | assignment-operator | open += 1',
      ),
    ).toMatchObject({ cause: 'hook-error', status: 'Killed' })
  }, 60_000)

  it('counts errors of the environment teardown against the mutant', async () => {
    /**
     * Only the environment's teardown, after the worker-scoped fixtures were
     * cleaned up, checks the resources the test left open or closed twice.
     */
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'environment'),
      ['src/pool.ts'],
      { separate: true },
    )
    let leaks = rows.filter(row => row.reference === 'killed')

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(fast.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(leaks).toHaveLength(5)
    expect(
      isolated.results
        .filter(result => result.cause === 'hook-error')
        .map(result => [describeMutant(result), result.message]),
    ).toStrictEqual([
      [
        'src/pool.ts | assignment-operator | getPool().open -= 1',
        '-2 left open',
      ],
      ['src/pool.ts | number-literal | 2', '1 left open'],
      [
        'src/pool.ts | assignment-operator | getPool().open += 1',
        '2 left open',
      ],
      ['src/pool.ts | number-literal | 2', '-1 left open'],
    ])
  }, 60_000)

  it('stops a worker whose environment teardown hangs with a mutant', async () => {
    /**
     * The environment's teardown waits for every resource to close, so it never
     * ends when the mutant leaves one open.
     */
    let started = performance.now()
    let result = await runMutants({
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: path.join(equivalenceRoot, 'stuck'),
      paths: ['src'],
      concurrency: 1,
      cache: false,
    })

    /**
     * Vitest stops waiting for a killed worker's answer only after a minute, at
     * the latest when the session closes.
     */
    expect(performance.now() - started).toBeLessThan(40_000)

    expect(
      result.results.map(entry => [
        entry.mutant.replacement,
        entry.status,
        entry.cause,
      ]),
    ).toStrictEqual([
      [';', 'Timeout', 'hang'],
      ['1', 'Timeout', 'hang'],
    ])
    /**
     * Each mutant hangs again when its timeout is confirmed.
     */
    expect(new Set(result.diagnostics.map(describeDiagnostic))).toStrictEqual(
      new Set(['worker-hang | test/pool.test.ts | ']),
    )
  }, 120_000)

  it('stops on an environment teardown that fails without mutants', async () => {
    await expect(
      runMutants({
        builtIns: createBuiltIns('vitest', vitestAdapter()),
        cwd: path.join(equivalenceRoot, 'leaky'),
        paths: ['src'],
        concurrency: 1,
        cache: false,
      }),
    ).rejects.toThrow('Tests fail without mutants; fix them first')
  }, 30_000)

  it('keeps concurrent tests concurrent by default, and warns that fast mode does not', async () => {
    /**
     * Two concurrent tests take an async lock; only overlapping calls wait on
     * it, so running them one at a time misses three mutants.
     */
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'concurrent'),
      ['src/lock.ts'],
      { hangs: result => result.cause === 'hit-limit' },
    )
    let waits = 'src/lock.ts | missing-await | busy'
    let hangs = rows.filter(row => row.reference === 'hangs')

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(
      rows
        .filter(row => row.reference !== 'hangs')
        .every(
          row =>
            row.isolated === row.reference ||
            (row.isolated === 'Timeout' && row.reference === 'killed'),
        ),
    ).toBe(true)
    /**
     * An endless synchronous loop only the second caller enters.
     */
    expect(hangs.map(row => [row.mutant, row.isolated])).toContainEqual([
      waits,
      'Timeout',
    ])
    expect(
      rows.find(
        row => row.mutant === 'src/lock.ts | comparison-operator | false',
      ),
    ).toMatchObject({ reference: 'killed', isolated: 'killed' })
    /**
     * The sequential dry run of fast mode never makes the second caller wait.
     */
    expect(rows.find(row => row.mutant === waits)?.fast).toBe('survived')
    expect(
      fast.diagnostics.map(diagnostic => [diagnostic.code, diagnostic.file]),
    ).toStrictEqual([['config-overridden', 'test/lock.test.ts']])
  }, 90_000)

  it('stops a test that loops only when repeated in fast mode, which a plain run passes', async () => {
    let hang = path.join(equivalenceRoot, 'hang')
    let shortened = shortenDryRuns(vitestAdapter(), { file: 5000, test: 300 })
    let reference = await runReferenceMutants(hang, [], {
      sources: ['src/flag.ts'],
    })

    expect(reference.original).toBe(true)
    await expect(
      runMutants({
        builtIns: createBuiltIns('vitest', shortened),
        paths: ['src'],
        concurrency: 1,
        cache: false,
        fast: true,
        cwd: hang,
      }),
    ).rejects.toThrow(
      'Tests hang without mutants: "loops on repeat" in test/flag.test.ts',
    )

    let isolated = await runMutants({
      builtIns: createBuiltIns('vitest', shortened),
      paths: ['src'],
      concurrency: 1,
      cache: false,
      cwd: hang,
    })

    expect(isolated.results.map(classifyVerdict)).toStrictEqual(['killed'])
  }, 30_000)

  it('gives the verdicts of the default mode with parallel units where no test shares a resource', async () => {
    let builtIns = createBuiltIns('vitest', vitestAdapter())
    let options = {
      cwd: equivalenceRoot,
      paths: ['src'],
      concurrency: 2,
      cache: false,
      builtIns,
    }
    let serial = await runMutants(options)
    let parallel = await runMutants({ ...options, parallelUnits: true })

    expect(parallel.diagnostics).toStrictEqual([])
    expect(parallel.runs).toStrictEqual(serial.runs)
    expect(listVerdicts(parallel)).toStrictEqual(listVerdicts(serial))
  }, 60_000)

  it('runs no module of the project in a spare worker before its unit, and shows tests what a new worker shows', async () => {
    let journal = await mkdtemp(path.join(tmpdir(), 'mootant-spare-'))
    vi.stubEnv('SPARE_JOURNAL', journal)
    vi.stubEnv('VITEST_WORKER_ID', undefined)
    vi.stubEnv('VITEST_POOL_ID', undefined)
    /**
     * Runs the mutants of the fixture with parallel units, with or without
     * spare workers.
     *
     * @param spares - Whether the session may keep spare workers.
     * @returns The verdicts, the loads of the setup file, what every worker
     *   showed its tests apart from the ids of its slot, and how many slots the
     *   workers had.
     */
    async function observe(spares: boolean): Promise<{
      environments: string[]
      verdicts: string[][]
      setups: string[]
      seen: string[]
      taken: number
      slots: number
    }> {
      let workers: { started: boolean }[] = []
      let { createForksPool: create } = await vi.importActual<typeof ForksPool>(
        '../../../adapters/vitest/create-forks-pool',
      )
      vi.mocked(createForksPool).mockImplementationOnce((vitest, ...rest) => {
        let { ForksPoolWorker: Worker } = vitest

        /**
         * Forks worker that notes whether it started a process.
         */
        class NotedWorker extends Worker {
          /**
           * Whether this worker started a process.
           */
          private readonly noted = { started: false }

          /**
           * Notes the worker.
           *
           * @param options - Pool options.
           */
          public constructor(options: ConstructorParameters<typeof Worker>[0]) {
            super(options)
            workers.push(this.noted)
          }

          /**
           * Notes and starts the process.
           *
           * @returns Resolves when it started.
           */
          public override start(): Promise<void> {
            this.noted.started = true
            return super.start()
          }
        }
        return create({ ...vitest, ForksPoolWorker: NotedWorker }, ...rest)
      })
      vi.mocked(readPreforkSwitch).mockReturnValueOnce(spares)
      await rm(journal, { recursive: true, force: true })
      await mkdir(journal)
      let result = await runMutants({
        builtIns: createBuiltIns('vitest', vitestAdapter()),
        cwd: path.join(equivalenceRoot, 'spare'),
        parallelUnits: true,
        paths: ['src'],
        concurrency: 2,
        cache: false,
      })
      let names = await readdir(journal)
      let records = await Promise.all(
        names
          .filter(name => name.endsWith('.json'))
          .map(
            async name =>
              JSON.parse(await readFile(path.join(journal, name), 'utf8')) as {
                env: [string, string][]
              },
          ),
      )
      let slots = new Set<string>()
      return {
        seen: records
          .map(record => {
            let environment = record.env.filter(([name, value]) => {
              if (name === 'VITEST_POOL_ID') {
                slots.add(value)
              }
              return name !== 'VITEST_POOL_ID' && name !== 'VITEST_WORKER_ID'
            })
            return JSON.stringify({ ...record, env: environment })
          })
          .toSorted(),
        environments: (
          await readFile(path.join(journal, 'environment.jsonl'), 'utf8')
        )
          .trim()
          .split('\n'),
        setups: (await readFile(path.join(journal, 'setup.jsonl'), 'utf8'))
          .trim()
          .split('\n'),
        verdicts: result.results.map(entry => [
          describeMutant(entry),
          entry.status,
        ]),
        taken: workers.filter(worker => !worker.started).length,
        slots: slots.size,
      }
    }

    try {
      let fresh = await observe(false)
      let spared = await observe(true)

      expect(fresh.taken).toBe(0)
      expect(spared.taken).toBeGreaterThan(0)
      expect(spared.verdicts).toStrictEqual(fresh.verdicts)
      expect(fresh.verdicts.length).toBeGreaterThan(1)
      expect(spared.setups).toStrictEqual(fresh.setups)
      expect(spared.environments).toStrictEqual(fresh.environments)
      expect(new Set([...spared.setups, ...spared.environments])).toStrictEqual(
        new Set([JSON.stringify({ task: true })]),
      )
      expect(spared.seen).toStrictEqual(fresh.seen)
      expect(spared.slots).toBe(fresh.slots)
    } finally {
      /* Cspell:disable-next-line */
      vi.unstubAllEnvs()
      await rm(journal, { recursive: true, force: true })
    }
  }, 60_000)

  it('never runs a test file twice at once', async () => {
    /**
     * Every unit of the test file uses one fixed file, so two units that ran at
     * once would kill equivalent mutants or let a mutant survive.
     */
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'shared'),
      ['src/render.ts'],
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(fast.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(
      rows.filter(row =>
        [
          'src/render.ts | comparison-operator | n >= 1',
          'src/render.ts | arithmetic-operator | n / 2',
        ].includes(row.mutant),
      ),
    ).toStrictEqual([
      expect.objectContaining({ reference: 'killed' }),
      expect.objectContaining({ reference: 'survived' }),
    ])
  }, 60_000)

  it('lets slow hooks use their own hook timeout in the dry run', async () => {
    let result = await runMutants({
      builtIns: createBuiltIns(
        'vitest',
        shortenDryRuns(vitestAdapter(), { file: 100, test: 100 }),
      ),
      cwd: path.join(equivalenceRoot, 'slow'),
      paths: ['src'],
      concurrency: 1,
      cache: false,
    })

    expect(result.results.map(classifyVerdict)).toStrictEqual(['killed'])
  }, 30_000)

  it('agrees with mutants applied by hand in Vue components and templates', async () => {
    /**
     * Scripts reach the Vue plugin in every form: inlined into the component
     * module, as the `?vue&type=script` request of a `tsx` script, and as an
     * external `<script src>` file. The card and the buttons are mounted in a
     * DOM, where their event handlers run.
     */
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'vue'),
      [
        'src/badge.vue',
        'src/card.vue',
        'src/counter.vue',
        'src/price.ts',
        'src/save.vue',
        'src/toggle.vue',
        'src/total.vue',
      ],
      {
        config: [
          "import vue from '@vitejs/plugin-vue'",
          '',
          'export default {',
          "  test: { include: ['*/test/**/*.test.ts'] },",
          '  plugins: [vue()],',
          '}',
          '',
        ].join('\n'),
      },
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(fast.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(getKilledFiles(rows)).toStrictEqual(
      new Set([
        'src/counter.vue',
        'src/toggle.vue',
        'src/badge.vue',
        'src/total.vue',
        'src/card.vue',
        'src/save.vue',
        'src/price.ts',
      ]),
    )
    /**
     * Template mutants are switched and attributed to the tests that render
     * them: the `v-if` branch renders only after the clicks, and each handler
     * runs only in the test that clicks its button.
     */
    let names = new Map(isolated.tests.map(test => [test.id, test.name]))
    let coverage = new Map(
      isolated.results
        .filter(result => result.mutant.scope === '<template>')
        .map(result => [
          result.mutant.replacement,
          [
            result.status,
            result.coveredBy
              .map(id => names.get(id)!)
              .toSorted(compareCodeUnits),
          ],
        ]),
    )

    expect(coverage.get('count / 2')).toStrictEqual([
      'Killed',
      ['counts clicks'],
    ])
    expect(coverage.get('count--')).toStrictEqual(['Killed', ['counts clicks']])
    expect(coverage.get('count++')).toStrictEqual([
      'Killed',
      ['adds one with the second button'],
    ])
    expect(coverage.get('""')).toStrictEqual([
      'Killed',
      [
        'adds one with the second button',
        'counts clicks',
        'lists the items without the skipped one',
      ],
    ])
    /**
     * No template mutant of the buttons is an Error: the rejected save still
     * reaches the error handler, the function handler compiles, and the guard
     * of its second statement leaves the condition whole.
     */
    expect(
      isolated.results
        .filter(
          result =>
            result.mutant.file === 'src/save.vue' &&
            result.mutant.scope === '<template>',
        )
        .map(result => `${result.mutant.replacement} ${result.status}`),
    ).toStrictEqual([
      'save() Survived',
      'ready Killed',
      'count >= 0 Killed',
      'count != 0 Killed',
      'count > 1 Survived',
      'count += 2 NoCoverage',
      '3 NoCoverage',
      'count += 1 Killed',
      '2 Killed',
    ])
    /**
     * The compiler hoists the defaults of `withDefaults` out of `setup`, so the
     * mutant runs while the component module loads.
     */
    expect(
      isolated.results.find(
        result =>
          describeMutant(result) === 'src/counter.vue | number-literal | 2',
      ),
    ).toMatchObject({ isolatedBecause: 'static', status: 'Killed' })
    /**
     * The compiler reads the model name as written, so only the labels of the
     * toggle are emptied.
     */
    expect(
      rows.filter(row => row.mutant === "src/toggle.vue | string-literal | ''"),
    ).toHaveLength(2)
  }, 120_000)

  it('agrees with mutants applied by hand in Svelte components, templates and modules', async () => {
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'svelte'),
      [
        'src/badge.svelte',
        'src/greeting.svelte',
        'src/stars.svelte',
        'src/tally.svelte.ts',
      ],
      {
        config: [
          "import { svelte } from '@sveltejs/vite-plugin-svelte'",
          '',
          'export default {',
          "  test: { include: ['*/test/**/*.test.ts'] },",
          '  plugins: [svelte({ configFile: false })],',
          '}',
          '',
        ].join('\n'),
      },
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(fast.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(getKilledFiles(rows)).toStrictEqual(
      new Set([
        'src/greeting.svelte',
        'src/tally.svelte.ts',
        'src/stars.svelte',
        'src/badge.svelte',
      ]),
    )
    /**
     * Template mutants are switched and attributed to the tests that render
     * them: each branch of the `{#if}` renders in one test only.
     */
    let names = new Map(isolated.tests.map(test => [test.id, test.name]))
    let coverage = new Map(
      isolated.results
        .filter(result => result.mutant.scope === '<template>')
        .map(result => [
          `${result.mutant.file} ${result.mutant.replacement}`,
          [
            result.status,
            result.coveredBy
              .map(id => names.get(id)!)
              .toSorted(compareCodeUnits),
          ],
        ]),
    )

    expect(coverage.get('src/badge.svelte label.toLowerCase()')).toStrictEqual([
      'Killed',
      ['shows the label without a count'],
    ])
    expect(coverage.get('src/badge.svelte count == 10')).toStrictEqual([
      'Killed',
      ['shows the count'],
    ])
    expect(coverage.get('src/badge.svelte count >= 0')).toStrictEqual([
      'Killed',
      ['shows the count', 'shows the label without a count'],
    ])
    expect(coverage.get("src/stars.svelte ''")).toStrictEqual([
      'Killed',
      ['draws a star per point'],
    ])
    /**
     * Svelte accepts the rune only at the top level of the constructor.
     */
    expect(
      rows.filter(row =>
        row.mutant.startsWith('src/tally.svelte.ts | statement-removal'),
      ),
    ).toStrictEqual([])
  }, 60_000)

  it('runs the test file named after the module first, takes its verdict first, and stops a unit at its first kill', async () => {
    /**
     * `test/scale.test.ts` is named after `src/scale.ts` but is the slowest
     * file; `test/cheap.test.ts` imports it directly and kills nothing;
     * `test/format.test.ts` reaches it through `src/format.ts`. The second test
     * of `test/scale.test.ts` loops for every mutant its first test kills, so a
     * unit that went on after the kill would time out.
     */
    let rounds = path.join(equivalenceRoot, 'rounds')
    let result = await runMutants({
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      paths: ['src'],
      concurrency: 2,
      cache: false,
      cwd: rounds,
    })
    let scale = result.results.filter(
      entry => entry.mutant.file === 'src/scale.ts',
    )
    let names = new Map(result.tests.map(test => [test.id, test.name]))
    let survivors = scale.filter(entry => entry.status === 'Survived')
    let unit = scale.find(entry => entry.mutant.replacement === "''")!

    expect(result.diagnostics).toStrictEqual([])
    expect(result.results.map(entry => entry.status)).not.toContain('Timeout')
    expect(
      scale
        .filter(entry => entry.status === 'Killed' && entry !== unit)
        .map(entry => [
          names.get(entry.killedBy!),
          path.relative(rounds, entry.killedIn!),
          entry.cause,
          entry.tries,
        ]),
    ).toStrictEqual(
      scale
        .filter(entry => entry.status === 'Killed' && entry !== unit)
        .map(() => ['doubles', 'test/scale.test.ts', 'assertion', 2]),
    )
    /**
     * The cheaper files reach the static mutant too, but the first round takes
     * only the file named after the module, which kills it.
     */
    expect(unit).toMatchObject({
      isolatedBecause: 'static',
      status: 'Killed',
      tries: 2,
    })
    expect(path.relative(rounds, unit.killedIn!)).toBe('test/scale.test.ts')
    /**
     * A survivor runs every file that reaches it, one more in each round.
     */
    expect(survivors.length).toBeGreaterThan(0)
    expect(survivors.every(entry => entry.tries === 3)).toBe(true)
    expect(result.runs.isolated).toBe(3)
  }, 60_000)

  it('gives Error to mutants that only a global setup runs', async () => {
    let result = await runMutants({
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      cwd: path.join(equivalenceRoot, 'global'),
      paths: ['src'],
      concurrency: 2,
      cache: false,
    })

    /**
     * A plain Vitest run fails with the first three: the global setup provides
     * the port the test checks. Mootant cannot switch code in the main process,
     * so it reports no verdict rather than NoCoverage.
     */
    expect(
      result.results.map(entry => [entry.mutant.replacement, entry.status]),
    ).toStrictEqual([
      ['4000 - 1', 'Error'],
      ['4001', 'Error'],
      ['2', 'Error'],
      ["''", 'Killed'],
    ])
    expect(result.diagnostics.map(describeDiagnostic)).toStrictEqual([
      'outside-workers | src/port.ts | ',
    ])
  }, 30_000)

  it('skips only the message mutants of logging calls and runs the rest as by hand', async () => {
    let directory = path.join(equivalenceRoot, 'logging')
    let { original, isolated, rows } = await runAllPaths(directory, [
      'src/report.ts',
    ])
    let listing = await listMutants({
      paths: ['src'],
      cwd: directory,
      skipped: true,
    })
    let { skipped, source } = listing.files[0]!

    expect(original).toBe(true)
    expectAgreement(rows)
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
      isolated.results.map(result => [
        source!.slice(result.mutant.start, result.mutant.end),
        result.mutant.replacement,
        result.status,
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

  it('gives a mutant the verdict of the whole run when it runs alone and Vitest relates its test only to another file', async () => {
    /**
     * `test/greet.test.ts` imports `src/service.ts` and mocks `src/api.ts` with
     * a factory that loads the real module through a helper, so Vitest relates
     * the test to `src/service.ts` only, which a run of the mutants of
     * `src/api.ts` alone does not switch.
     */
    let directory = path.join(equivalenceRoot, 'mocked')
    let { original, isolated, rows } = await runAllPaths(
      directory,
      ['src/api.ts', 'src/service.ts'],
      { separate: true },
    )
    let api = isolated.results.filter(
      result => result.mutant.file === 'src/api.ts',
    )

    expect(original).toBe(true)
    expectAgreement(rows)
    expect(api.map(result => result.status)).toStrictEqual([
      'Survived',
      'Killed',
    ])

    let options = {
      builtIns: createBuiltIns('vitest', vitestAdapter()),
      paths: ['src'],
      cwd: directory,
      concurrency: 2,
      cache: false,
    }
    let alone = [
      await runMutants({ ...options, mutantIds: [api[0]!.mutant.id] }),
      await runMutants({ ...options, mutantIds: [api[1]!.mutant.id] }),
    ]
    let narrow = await runMutants({ ...options, paths: ['src/api.ts'] })

    expect(
      alone.map(run =>
        run.results.map(result => [result.mutant.id, result.status]),
      ),
    ).toStrictEqual(api.map(result => [[result.mutant.id, result.status]]))
    expect(alone.flatMap(run => run.diagnostics)).toStrictEqual([])
    /**
     * A run of the path `src/api.ts` relates no other file, so Vitest selects
     * no test, as the compatibility notes say.
     */
    expect(narrow.results.map(result => result.status)).toStrictEqual([
      'NoCoverage',
      'NoCoverage',
    ])
  }, 60_000)

  it('agrees with mutants applied by hand in Vitest projects with a Vite server of their own', async () => {
    /**
     * Vitest gives a Vite server of its own to the projects `a` (a folder of
     * `packages/*`), `b` (a configuration file in such a folder), `rooted` (its
     * own root) and `plugged` (its own plugins); only `shared` runs on the root
     * server. The tests of `a` miss two mutants.
     */
    let files = [
      'packages/a/src/adult.ts',
      'packages/b/src/multiply.ts',
      'plugged/src/divide.ts',
      'rooted/src/subtract.ts',
      'shared/src/add.ts',
    ]
    let { original, isolated, fast, rows } = await runAllPaths(
      path.join(equivalenceRoot, 'projects'),
      files,
      { separate: true, paths: files },
    )

    expect(original).toBe(true)
    expect(isolated.diagnostics).toStrictEqual([])
    expect(fast.diagnostics).toStrictEqual([])
    expectAgreement(rows)
    expect(getKilledFiles(rows)).toStrictEqual(new Set(files))
  }, 120_000)
})
