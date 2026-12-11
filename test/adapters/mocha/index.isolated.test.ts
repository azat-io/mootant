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
import { writeFile, readFile, readdir, mkdtemp, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { TestAdapter } from '../../../types/adapter/test-adapter'
import type { MutantResult } from '../../../types/run/mutant-result'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { createMochaScope } from '../../helpers/create-mocha-scope'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { getMochaMajors } from '../../helpers/get-mocha-majors'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { mochaAdapter } from '../../../adapters/mocha/index'
import { buildPreload } from '../../helpers/build-preload'
import { listMutants } from '../../../core/list-mutants'
import { runMutants } from '../../../core/run-mutants'
import { holdPort } from '../../helpers/hold-port'

/* Cspell:words crossfile roothook */

/**
 * Message of a mutant whose units gave no facts twice.
 */
const UNREPORTED = 'The test runner did not report this mutant.'

/**
 * What a run of mutants of a fixture, `basic` in most rows, gave.
 */
interface BasicRun {
  /**
   * Facts of the isolated units of each mutant, in the order the mutants were
   * given and their units ran; null for a unit without facts.
   */
  units: (IsolatedFacts | null)[][]

  /**
   * Warnings and errors the run reported.
   */
  diagnostics: Diagnostic[]

  /**
   * Verdicts of the mutants, in the order they were given.
   */
  verdicts: MutantResult[]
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
let { clearVariables, createProject, directories, cleanUp } = createMochaScope()

/**
 * Whether the Node of this process, which runs the test processes, strips the
 * types of TypeScript files by default, as Node 22.18 and later do: the spec of
 * the `loaders` fixture takes a test of a TypeScript ES module.
 */
let typescript = typeof process.features.typescript === 'string'

/**
 * Runs some mutants of a copy of a fixture, `basic` in most rows, as `mootant
 * run src --mutant` does with two workers and no cache, and keeps the facts of
 * every isolated unit the session gives back.
 *
 * @param root - Root of the copy.
 * @param mutants - The mutants, each as its file, mutator and replacement
 *   joined by `|`.
 * @param adapter - The Mocha adapter, with the options of the row, or with its
 *   session wrapped.
 * @returns The verdicts, the facts of the units of each mutant and the
 *   diagnostics.
 * @throws {Error} When the fixture has no mutant of a description, or more than
 *   one.
 */
async function runBasic(
  root: string,
  mutants: string[],
  adapter: TestAdapter = mochaAdapter(),
): Promise<BasicRun> {
  let listing = await listMutants({ paths: ['src'], cwd: root })
  let listed = listing.files.flatMap(file => file.mutants)
  let ids = mutants.map(description => {
    // eslint-disable-next-line azat-io/no-repeated-array-search -- A row names a few mutants.
    let [found, ...others] = listed.filter(
      mutant =>
        [mutant.file, mutant.mutator, mutant.replacement].join(' | ') ===
        description,
    )
    if (found === undefined || others.length > 0) {
      throw new Error(`The fixture has no single mutant ${description}.`)
    }
    return found.id
  })
  let units = ids.map((): (IsolatedFacts | null)[] => [])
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
            for (let [index, unit] of plan.units.entries()) {
              units[ids.indexOf(unit.mutant)]!.push(byUnit.get(index) ?? null)
            }
            return isolated
          },
        }
      },
    }),
    paths: ['src'],
    mutantIds: ids,
    concurrency: 2,
    cache: false,
    cwd: root,
  })
  let verdicts = new Map(result.results.map(entry => [entry.mutant.id, entry]))
  return {
    verdicts: ids.map(id => verdicts.get(id)!),
    diagnostics: result.diagnostics,
    units,
  }
}

/**
 * Makes a directory where the test files and global fixtures of a copy of a
 * fixture count their loads, removed after the test.
 *
 * @returns Absolute path of the directory.
 */
async function createLoadLog(): Promise<string> {
  let directory = await mkdtemp(path.join(tmpdir(), 'mootant-loads-'))
  directories.push(directory)
  return directory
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

  it('kills a mutant on the try of a test that fails after reaching it, survives one the tests reach and miss, and leaves one no test reaches uncovered', async () => {
    let root = await createProject('basic')
    let test = path.join(root, 'test/math.test.js')

    let { verdicts, units } = await runBasic(root, [
      'src/math.js | arithmetic-operator | left',
      'src/math.js | comparison-operator | value >= 0',
      'src/math.js | arithmetic-operator | value / 2',
    ])

    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.cause,
        verdict.killedBy,
        verdict.coveredBy,
      ]),
    ).toStrictEqual([
      [
        'Killed',
        'assertion',
        getTestId(root, test, { name: 'math > adds', occurrence: 0 }),
        [getTestId(root, test, { name: 'math > adds', occurrence: 0 })],
      ],
      [
        'Survived',
        null,
        null,
        [
          getTestId(root, test, {
            name: 'math > tells a positive number',
            occurrence: 0,
          }),
        ],
      ],
      ['NoCoverage', null, null, []],
    ])
    expect(units[0]).toStrictEqual(
      [0, 1].map((): unknown =>
        expect.objectContaining({
          tests: [
            {
              test: getTestId(root, test, {
                name: 'math > adds',
                occurrence: 0,
              }),
              message: 'Expected values to be strictly equal:',
              duration: expect.any(Number) as number,
              hits: expect.any(Number) as number,
              mutant: verdicts[0]!.mutant.id,
              timedOut: false,
              skipped: false,
              reached: true,
              failed: true,
              covers: null,
              strays: [],
            },
          ],
          incomplete: null,
          loadError: null,
          hookError: null,
          timedOut: false,
          reached: true,
          strays: [],
        }),
      ),
    )
    expect(units[1]).toStrictEqual([
      expect.objectContaining({
        tests: [
          expect.objectContaining({ reached: false, failed: false }),
          expect.objectContaining({ failed: false, reached: true }),
        ],
        reached: true,
      }),
    ])
    expect(units[2]).toStrictEqual([])
  })

  it('counts a kill once a second unit repeats it, so a test that failed only in the first unit gives Survived and a warning, while a real failure stays Killed', async () => {
    let root = await createProject('chance')
    let log = await mkdtemp(path.join(tmpdir(), 'mootant-chance-'))
    directories.push(log)

    /**
     * "takes everything off at 100 percent" fails only in the first process
     * where `percent >= 100` makes the discount throw, as a test that fails by
     * chance would, while `price +` fails both tests in every process.
     */
    let { diagnostics, verdicts, units } = await runBasic(
      root,
      [
        'src/price.js | comparison-operator | percent >= 100',
        'src/price.js | arithmetic-operator | price + (price * percent) / 100',
      ],
      mochaAdapter({ env: { CHANCE_LOG: log } }),
    )

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause, verdict.tries]),
    ).toStrictEqual([
      ['Survived', null, 2],
      ['Killed', 'assertion', 2],
    ])
    expect(units.map(found => found.length)).toStrictEqual([2, 2])
    expect(diagnostics).toStrictEqual([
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
    await expect(readFile(path.join(log, 'failed'), 'utf8')).resolves.toMatch(
      /^\d+\n$/u,
    )
  })

  it.runIf(typescript)(
    'kills mutants of CommonJS sources that a require hook compiles from what it reads, under tsx/cjs and under a hook of the project',
    async () => {
      let root = await createProject('loaders')

      let { diagnostics, verdicts, units } = await runBasic(root, [
        'src/double.ts | arithmetic-operator | value / Factor.Double',
        'src/half.js | arithmetic-operator | value * 2',
      ])

      expect(
        verdicts.map(verdict => [verdict.status, verdict.cause]),
      ).toStrictEqual([
        ['Killed', 'assertion'],
        ['Killed', 'assertion'],
      ])
      expect(units.map(found => found.includes(null))).toStrictEqual([
        false,
        false,
      ])
      expect(diagnostics).toStrictEqual([])
    },
  )

  it('reads what fails after the reach as Mocha reports it: a suite hook as a hook error, an each hook, an uncaught error and a second done as failures of their test, its own timeout as a timeout, and an error after its end as a stray', async () => {
    let root = await createProject('basic')
    let session = path.join(root, 'test/session.test.js')

    let { verdicts, units } = await runBasic(root, [
      "src/session.js | method-call | url.endsWith('memory:')",
      'src/session.js | comparison-operator | true',
      'src/session.js | boolean-literal | false',
      'src/session.js | comparison-operator | session.items.length >= 1',
      'src/reader.js | comparison-operator | text.length >= 0',
      'src/visit.js | comparison-operator | left >= 0',
      'src/reply.js | comparison-operator | message.length > 1',
      'src/defer.js | comparison-operator | true',
    ])

    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.cause,
        verdict.killedBy,
        verdict.message,
      ]),
    ).toStrictEqual([
      ['Killed', 'hook-error', null, 'Cannot connect to memory://'],
      ['Killed', 'hook-error', null, 'The session is closed already'],
      [
        'Killed',
        'assertion',
        getTestId(root, session, {
          name: 'session > items > starts with none',
          occurrence: 0,
        }),
        'The session is closed',
      ],
      [
        'Killed',
        'assertion',
        getTestId(root, session, {
          name: 'session > items > takes one',
          occurrence: 0,
        }),
        'A test left more than one item behind',
      ],
      [
        'Killed',
        'assertion',
        getTestId(root, path.join(root, 'test/reader.test.js'), {
          name: 'readLater > reads the text on the next turn',
          occurrence: 0,
        }),
        'Nothing to read',
      ],
      [
        'Killed',
        'assertion',
        getTestId(root, path.join(root, 'test/visit.test.js'), {
          name: 'forEachLater > calls back once every item is visited',
          occurrence: 0,
        }),
        expect.stringMatching(/^done\(\) called multiple times in test </u),
      ],
      [
        'Timeout',
        'time-limit',
        getTestId(root, path.join(root, 'test/reply.test.js'), {
          name: 'reply > answers with the message',
          occurrence: 0,
        }),
        expect.stringMatching(/^Timeout of 100ms exceeded\./u),
      ],
      ['Killed', 'stray-error', null, 'run is not a function'],
    ])
    expect(
      units.map(facts => facts.map(entry => [entry?.hookError, entry?.strays])),
    ).toStrictEqual([
      [
        ['Cannot connect to memory://', []],
        ['Cannot connect to memory://', []],
      ],
      [
        ['The session is closed already', []],
        ['The session is closed already', []],
      ],
      /**
       * The session starts closed, so `after` fails as well, and the failed
       * test still decides the verdict.
       */
      [
        ['The session is closed already', []],
        ['The session is closed already', []],
      ],
      [
        [null, []],
        [null, []],
      ],
      [
        [null, []],
        [null, []],
      ],
      [
        [null, []],
        [null, []],
      ],
      [
        [null, []],
        [null, []],
      ],
      [
        [null, ['run is not a function']],
        [null, ['run is not a function']],
      ],
    ])
  })

  it('kills a mutant on the try of a test that skipped itself when its after each hook fails after the reach', async () => {
    let root = await createProject('basic')
    let test = path.join(root, 'test/skip.test.js')

    let { verdicts, units } = await runBasic(root, [
      'src/skip.js | comparison-operator | locks.size >= 0',
    ])

    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.cause,
        verdict.killedBy,
        verdict.message,
      ]),
    ).toStrictEqual([
      [
        'Killed',
        'assertion',
        getTestId(root, test, { name: 'locks > skips itself', occurrence: 0 }),
        'A test kept a lock',
      ],
    ])
    expect(units).toStrictEqual([
      [0, 1].map((): unknown =>
        expect.objectContaining({
          tests: [
            expect.objectContaining({
              skipped: true,
              reached: true,
              failed: true,
            }),
          ],
        }),
      ),
    ])
  })

  it.each(getMochaMajors())(
    'stops a unit on Mocha %i at the first test that fails after the reach, so no test after it runs',
    async major => {
      let root = await createProject('basic', major)
      let test = path.join(root, 'test/tally.test.js')

      let { verdicts, units } = await runBasic(root, [
        'src/tally.js | assignment-operator | sum -= value',
      ])

      expect(verdicts.map(verdict => verdict.status)).toStrictEqual(['Killed'])
      expect(
        units[0]!.map(facts =>
          facts?.tests.map(entry => [entry.test, entry.failed]),
        ),
      ).toStrictEqual(
        [0, 1].map(() => [
          [
            getTestId(root, test, {
              name: 'total > adds the values',
              occurrence: 0,
            }),
            true,
          ],
        ]),
      )
    },
  )

  it.each([
    ['fails', 'server', "src/server.js | string-literal | ''"],
    ['runs out of time', 'store', "src/store.js | string-literal | ''"],
  ])(
    'gives no facts when a suite hook %s before a later test reaches the mutant, which reads Error after its rerun',
    async (_, name, mutant) => {
      let root = await createProject('basic')
      let log = await createLoadLog()

      let { diagnostics, verdicts, units } = await runBasic(
        root,
        [mutant],
        mochaAdapter({ env: { LOAD_LOG: log } }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.message]),
      ).toStrictEqual([['Error', UNREPORTED]])
      expect(units).toStrictEqual([[null, null]])
      expect(diagnostics).toStrictEqual([])
      await expect(readFile(path.join(log, name), 'utf8')).resolves.toBe(
        'load\nload\nload\n',
      )
    },
  )

  it.each([
    ['exits', 'quit', 'src/quit.js | comparison-operator | true'],
    ['hangs', 'poll', 'src/poll.js | condition | false'],
  ])(
    'gives no facts when a unit %s before it reaches the mutant, which reads Error after its rerun',
    async (_, name, mutant) => {
      let root = await createProject('basic')
      let log = await createLoadLog()

      let { verdicts, units } = await runBasic(
        root,
        [mutant],
        mochaAdapter({ env: { LOAD_LOG: log } }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.message]),
      ).toStrictEqual([['Error', UNREPORTED]])
      expect(units).toStrictEqual([[null, null]])
      await expect(readFile(path.join(log, name), 'utf8')).resolves.toBe(
        'load\nload\nload\n',
      )
    },
  )

  it('reads a unit that exits after the reach as a crash, which kills once the unit crashes again', async () => {
    let root = await createProject('basic')

    let { verdicts, units } = await runBasic(root, [
      'src/quit.js | comparison-operator | true',
    ])

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause]),
    ).toStrictEqual([['Killed', 'crash']])
    expect(units).toStrictEqual([
      [
        expect.objectContaining({ incomplete: 'crash', reached: true }),
        expect.objectContaining({ incomplete: 'crash', reached: true }),
      ],
    ])
  })

  it('reads a unit that hangs after the reach as a hang, which times out once the doubled time confirms it', async () => {
    let root = await createProject('basic')

    let { diagnostics, verdicts, units } = await runBasic(root, [
      'src/poll.js | condition | false',
    ])

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause]),
    ).toStrictEqual([['Timeout', 'hang']])
    expect(units).toStrictEqual([
      [
        expect.objectContaining({ incomplete: 'hang', reached: true }),
        expect.objectContaining({ incomplete: 'hang', reached: true }),
      ],
    ])
    expect(diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual([
      'worker-hang',
      'worker-hang',
    ])
  })

  it('reads the hit limit passed after the reach as a timeout, confirmed with a raised limit', async () => {
    let root = await createProject('basic')

    let { verdicts, units } = await runBasic(root, [
      'src/settle.js | missing-await | pending.promise',
    ])

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause]),
    ).toStrictEqual([['Timeout', 'hit-limit']])
    expect(units).toStrictEqual([
      [
        expect.objectContaining({ incomplete: null, reached: true }),
        expect.objectContaining({ incomplete: null, reached: true }),
      ],
    ])
  })

  it('gives no facts when a unit passes its hit limit before it reaches the mutant, which reads Error after its rerun', async () => {
    let root = await createProject('basic')
    let log = await createLoadLog()

    let { verdicts, units } = await runBasic(
      root,
      ['src/countdown.js | comparison-operator | steps >= 0'],
      mochaAdapter({ env: { LOAD_LOG: log } }),
    )

    expect(
      verdicts.map(verdict => [verdict.status, verdict.message]),
    ).toStrictEqual([['Error', UNREPORTED]])
    expect(units).toStrictEqual([[null, null]])
    await expect(readFile(path.join(log, 'countdown'), 'utf8')).resolves.toBe(
      'load\nload\nload\n',
    )
  })

  it('kills a static mutant whose module fails to load with it', async () => {
    let root = await createProject('basic')

    let { verdicts, units } = await runBasic(root, [
      'src/limits.js | comparison-operator | limits.attempts != 1',
    ])

    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.cause,
        verdict.message,
        verdict.isolatedBecause,
      ]),
    ).toStrictEqual([
      ['Killed', 'load-error', 'A task needs at least one attempt', 'static'],
    ])
    expect(units).toStrictEqual([
      [0, 1].map((): unknown =>
        expect.objectContaining({
          loadError: 'A task needs at least one attempt',
          incomplete: null,
          tests: [],
        }),
      ),
    ])
  })

  it("keeps the facts of a unit that mootant stops after Mocha's end, which is no hang", async () => {
    let root = await createProject('basic')
    let log = await createLoadLog()

    let { verdicts, units } = await runBasic(
      root,
      ['src/linger.js | comparison-operator | cache.size >= 0'],
      mochaAdapter({ env: { LOAD_LOG: log } }),
    )

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause]),
    ).toStrictEqual([['Survived', null]])
    expect(units).toStrictEqual([
      [
        expect.objectContaining({
          tests: [expect.objectContaining({ failed: false, reached: true })],
          incomplete: null,
          reached: true,
        }),
      ],
    ])
    expect(
      (await readdir(log)).filter(name => name.startsWith('linger')),
    ).toStrictEqual(['linger'])
    await expect(readFile(path.join(log, 'linger'), 'utf8')).resolves.toBe(
      'load\nload\n',
    )
  })

  it("covers a site that a timer first evaluates after Mocha's end, and kills its mutant on the error that follows, as plain Mocha exits with 7", async () => {
    let root = await createProject('late')

    let { verdicts, units } = await runBasic(root, [
      'src/later.js | number-literal | 3',
      'src/later.js | statement-removal | ;',
    ])

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause]),
    ).toStrictEqual([
      ['Killed', 'stray-error'],
      ['Killed', 'stray-error'],
    ])
    expect(
      units.map(facts => facts.map(entry => [entry?.reached, entry?.strays])),
    ).toStrictEqual([
      [0, 1].map(() => [true, ['Expected values to be strictly equal:']]),
      [0, 1].map(() => [true, ['later is not a function']]),
    ])
  })

  it("gives no hit-limit timeout for the site evaluations of a timer after Mocha's end, which the dry run counts", async () => {
    let root = await createProject('late')
    await writeFile(
      path.join(root, '.mootantrc.json'),
      JSON.stringify({ run: { hitLimit: { floor: 1000 } } }),
    )

    let { verdicts, units } = await runBasic(root, [
      'src/count.js | comparison-operator | steps <= 0',
    ])

    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause]),
    ).toStrictEqual([['Survived', null]])
    expect(units).toStrictEqual([
      [expect.objectContaining({ incomplete: null, reached: true })],
    ])
  })

  it('gives no facts when test processes end before mootant sets up its module hooks, which reads Error after its rerun', async () => {
    let root = await createProject('fixtures')
    let adapter = mochaAdapter()
    let moved = `${preload.path}.moved`

    /**
     * The session's own inspect and its dry run need the preload, so it goes
     * away only while the units start their test processes.
     */
    let { diagnostics, verdicts, units } = await runBasic(
      root,
      ['src/stock.js | comparison-operator | stock.items.length > 1'],
      {
        ...adapter,
        start: async context => {
          let session = await adapter.start(context)
          return {
            ...session,
            runIsolated: async plan => {
              await rename(preload.path, moved)
              try {
                return await session.runIsolated(plan)
              } finally {
                await rename(moved, preload.path)
              }
            },
          }
        },
      },
    )

    expect(
      verdicts.map(verdict => [verdict.status, verdict.message]),
    ).toStrictEqual([['Error', UNREPORTED]])
    expect(units).toStrictEqual([[null, null]])
    expect(diagnostics).toStrictEqual([])
  })

  it.each(
    getMochaMajors().flatMap(major =>
      (
        [
          ['fails', {}],
          ['never ends', { STOCK_LISTEN: 'retry' }],
          ['leaves a listen that fails after it', { STOCK_LISTEN: 'later' }],
        ] as const
      ).map(([what, variables]) => [major, what, variables] as const),
    ),
  )(
    'gives no facts on Mocha %i when global setup %s on a port that another unit holds, whether the mutant was reached or not, which reads Error after its rerun',
    async (major, _, variables) => {
      let root = await createProject('fixtures', major)
      let log = await createLoadLog()
      let { release, port } = await holdPort()
      await release()

      /**
       * Setup reaches the first mutant before it starts the server, and only
       * the tests reach the second.
       */
      let { diagnostics, verdicts, units } = await runBasic(
        root,
        [
          'src/stock.js | comparison-operator | stock.items.length > 1',
          'src/stock.js | method-call | stock.items',
        ],
        mochaAdapter({
          env: { ...variables, STOCK_PORT: String(port), LOAD_LOG: log },
        }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.message]),
      ).toStrictEqual([
        ['Error', UNREPORTED],
        ['Error', UNREPORTED],
      ])
      expect(units).toStrictEqual([
        [null, null],
        [null, null],
      ])
      expect(diagnostics).toStrictEqual([])
      await expect(readFile(path.join(log, 'fixtures'), 'utf8')).resolves.toBe(
        'load\n'.repeat(5),
      )
    },
  )

  it('reads an uncaught error that ends a unit before Mocha made its runner as a load error, which kills no mutant the unit had not reached and reads Error naming its file after its rerun', async () => {
    let root = await createProject('fixtures')
    let log = await createLoadLog()

    let { verdicts, units } = await runBasic(
      root,
      ["src/label.js | string-literal | ''"],
      mochaAdapter({
        command: 'mocha --no-config edge/none.spec.mjs',
        env: { LOAD_LOG: log },
      }),
    )

    expect(
      verdicts.map(verdict => [verdict.status, verdict.message]),
    ).toStrictEqual([
      [
        'Error',
        'edge/none.spec.mjs failed to load before it reached this mutant: The cache was cold.',
      ],
    ])
    expect(units).toStrictEqual([
      [0, 1].map((): unknown =>
        expect.objectContaining({
          loadError: 'The cache was cold.',
          incomplete: null,
          reached: false,
        }),
      ),
    ])
    await expect(readFile(path.join(log, 'none'), 'utf8')).resolves.toBe(
      'load\nload\nload\n',
    )
  })

  it.each([
    ['a stray', 'stray', 'edge/stray.spec.js'],
    [
      'an uncaught error before Mocha made its runner, which a handler of the project caught,',
      'caught',
      'edge/caught.spec.mjs',
    ],
    [
      "a listen that failed while Mocha's runner waited to start, for which Mocha made up a run,",
      'listen',
      'edge/listen.spec.js',
    ],
  ])(
    'gives no facts when %s came before a later test reached the mutant, which reads Error after its rerun',
    async (_, name, file) => {
      let root = await createProject('fixtures')
      let log = await createLoadLog()
      let { port } = await holdPort()

      let { diagnostics, verdicts, units } = await runBasic(
        root,
        ["src/label.js | string-literal | ''"],
        mochaAdapter({
          env: { STOCK_PORT: String(port), LOAD_LOG: log },
          command: `mocha --no-config ${file}`,
        }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.message]),
      ).toStrictEqual([['Error', UNREPORTED]])
      expect(units).toStrictEqual([[null, null]])
      expect(diagnostics).toStrictEqual([])
      await expect(readFile(path.join(log, name), 'utf8')).resolves.toBe(
        'load\nload\nload\n',
      )
    },
  )

  it.each(getMochaMajors())(
    'keeps the facts of a unit on Mocha %i that ends the process in global teardown, which is no crash',
    async major => {
      let root = await createProject('fixtures', major)

      let { verdicts, units } = await runBasic(
        root,
        [
          'src/stock.js | comparison-operator | stock.items.length > 1',
          'src/stock.js | comparison-operator | true',
        ],
        mochaAdapter({ env: { STOCK_TEARDOWN: 'exit' } }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.cause]),
      ).toStrictEqual([
        ['Survived', null],
        ['Killed', 'assertion'],
      ])
      expect(units).toStrictEqual([
        [expect.objectContaining({ incomplete: null, reached: true })],
        [
          expect.objectContaining({ incomplete: null, reached: true }),
          expect.objectContaining({ incomplete: null, reached: true }),
        ],
      ])
    },
  )

  it.each(getMochaMajors())(
    'keeps the facts of a unit on Mocha %i whose global teardown the mutant fails, which kills nothing',
    async major => {
      let root = await createProject('fixtures', major)

      let { diagnostics, verdicts, units } = await runBasic(root, [
        'src/stock.js | comparison-operator | stock.items.length != 1',
      ])

      expect(
        verdicts.map(verdict => [verdict.status, verdict.cause]),
      ).toStrictEqual([['Survived', null]])
      expect(units).toStrictEqual([
        [
          expect.objectContaining({
            tests: [
              expect.objectContaining({ failed: false }),
              expect.objectContaining({ failed: false }),
            ],
            incomplete: null,
            hookError: null,
            reached: true,
          }),
        ],
      ])
      expect(diagnostics).toStrictEqual([])
    },
  )

  it('kills a mutant that leaves a test file without tests under --fail-zero, with a --file that gives the file what it needs', async () => {
    let root = await createProject('fixtures')

    let { verdicts, units } = await runBasic(
      root,
      ['src/tasks.js | array-element | ', "src/tasks.js | string-literal | ''"],
      mochaAdapter({
        command:
          'mocha --no-config --file=support/globals.js --fail-zero edge/zero.spec.js',
      }),
    )

    /**
     * The assertion fails on the global that the --file gives, not on a missing
     * one.
     */
    expect(
      verdicts.map(verdict => [verdict.status, verdict.cause, verdict.message]),
    ).toStrictEqual([
      [
        'Killed',
        'hook-error',
        'Mocha found no test in edge/zero.spec.js, and --fail-zero fails such a run.',
      ],
      ['Killed', 'assertion', 'The expression evaluated to a falsy value:'],
    ])
    expect(units).toStrictEqual([
      [
        expect.objectContaining({ reached: true, tests: [] }),
        expect.objectContaining({ reached: true, tests: [] }),
      ],
      [0, 1].map((): unknown =>
        expect.objectContaining({
          tests: [expect.objectContaining({ reached: true, failed: true })],
          hookError: null,
        }),
      ),
    ])
  })

  it.each(getMochaMajors())(
    'reads the last attempt of a retried test on Mocha %i, so a mutant that fails it only there kills, one whose failed attempt passes on retry survives, and one that fails every attempt kills',
    async major => {
      let root = await createProject('basic', major)
      let test = path.join(root, 'test/retry.test.js')
      let [first, last, empty] = [
        'takes the first item',
        'takes the last item once the service is up',
        'tells an empty list on its second try',
      ].map(name =>
        getTestId(root, test, { name: `retry > ${name}`, occurrence: 0 }),
      )

      let { verdicts, units } = await runBasic(
        root,
        [
          'src/retry.js | number-literal | 1',
          'src/retry.js | arithmetic-operator | items.length + 1',
          'src/retry.js | comparison-operator | items.length >= 0',
        ],
        mochaAdapter({ command: 'mocha --no-config test/retry.test.js' }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.killedBy]),
      ).toStrictEqual([
        ['Killed', first],
        ['Killed', last],
        ['Survived', null],
      ])
      expect(
        units.map(facts =>
          facts.map(unit =>
            unit?.tests.map(entry => [entry.test, entry.failed, entry.reached]),
          ),
        ),
      ).toStrictEqual([
        [[[first, true, true]], [[first, true, true]]],
        [0, 1].map(() => [
          [first, false, false],
          [last, true, true],
        ]),
        [
          [
            [first, false, false],
            [last, false, false],
            [empty, false, true],
          ],
        ],
      ])
    },
  )

  it('kills a mutant on the try of the next test, which the timer that a test left fails', async () => {
    let root = await createProject('basic')
    let test = path.join(root, 'test/timer.test.js')
    let [schedules, waits] = ['schedules a job', 'waits a while'].map(name =>
      getTestId(root, test, { name: `schedule > ${name}`, occurrence: 0 }),
    )

    let { verdicts, units } = await runBasic(
      root,
      ['src/timer.js | comparison-operator | true'],
      mochaAdapter({ command: 'mocha --no-config test/timer.test.js' }),
    )

    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.cause,
        verdict.killedBy,
        verdict.coveredBy,
      ]),
    ).toStrictEqual([['Killed', 'assertion', waits, [waits]]])
    expect(
      units[0]!.map(facts =>
        facts?.tests.map(entry => [
          entry.test,
          entry.failed,
          entry.reached,
          entry.message,
        ]),
      ),
    ).toStrictEqual(
      [0, 1].map(() => [
        [schedules, false, false, null],
        [waits, true, true, 'The job is not a function'],
      ]),
    )
  })

  it('kills a mutant that only a test that skips itself reaches, before this.skip() or in the before each hook that skips it, since the dry run and the units list such a test with what it reached', async () => {
    let root = await createProject('basic')
    let test = path.join(root, 'test/pending.test.js')
    let [platform, runtime] = [
      'pending > checks the platform before it skips itself',
      'pending > runtime > is checked before the hook skips the test',
    ].map(name => getTestId(root, test, { occurrence: 0, name }))
    let adapter = mochaAdapter({
      command: 'mocha --no-config test/pending.test.js',
    })
    let tested: string[] = []

    let { verdicts, units } = await runBasic(
      root,
      [
        'src/pending.js | comparison-operator | true',
        'src/pending.js | condition | true',
      ],
      {
        ...adapter,
        start: async context => {
          let session = await adapter.start(context)
          return {
            ...session,
            dryRun: async request => {
              let result = await session.dryRun(request)
              tested.push(...result.tests.map(entry => entry.name))
              return result
            },
          }
        },
      },
    )

    /**
     * Plain Mocha fails the test under each of these mutants.
     */
    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.cause,
        verdict.killedBy,
      ]),
    ).toStrictEqual([
      ['Killed', 'assertion', platform],
      ['Killed', 'assertion', runtime],
    ])
    expect(
      units.map(facts =>
        facts.map(entry =>
          entry?.tests.map(found => [
            found.test,
            found.skipped,
            found.reached,
            found.failed,
          ]),
        ),
      ),
    ).toStrictEqual([
      [[[platform, false, true, true]], [[platform, false, true, true]]],
      [0, 1].map(() => [
        [platform, true, false, false],
        [runtime, false, true, true],
      ]),
    ])
    expect(tested).toStrictEqual([
      'pending > checks the platform before it skips itself',
      'pending > runtime > is checked before the hook skips the test',
    ])
  })

  it.each(getMochaMajors())(
    'kills a mutant on Mocha %i whose global fails its test under --check-leaks after the test passed',
    async major => {
      let root = await createProject('basic', major)
      let test = getTestId(root, path.join(root, 'test/leak.test.js'), {
        name: 'remember > keeps a name',
        occurrence: 0,
      })

      let { verdicts, units } = await runBasic(
        root,
        ['src/leak.js | comparison-operator | registry.size != 100'],
        mochaAdapter({
          command: 'mocha --no-config --check-leaks test/leak.test.js',
        }),
      )

      expect(
        verdicts.map(verdict => [
          verdict.status,
          verdict.killedBy,
          verdict.message,
        ]),
      ).toStrictEqual([
        ['Killed', test, "global leak(s) detected: 'lastRemembered'"],
      ])
      expect(
        units[0]!.map(facts =>
          facts?.tests.map(entry => [entry.test, entry.failed, entry.reached]),
        ),
      ).toStrictEqual([[[test, true, true]], [[test, true, true]]])
    },
  )

  it.each(getMochaMajors())(
    'kills a mutant on Mocha %i that leaves a test without a body under --forbid-pending, which fails with no test event before it',
    async major => {
      let root = await createProject('basic', major)
      let test = getTestId(root, path.join(root, 'test/forbid.test.js'), {
        name: 'release checks > builds',
        occurrence: 0,
      })

      let { verdicts, units } = await runBasic(
        root,
        ['src/forbid.js | boolean-literal | false'],
        mochaAdapter({
          command: 'mocha --no-config --forbid-pending test/forbid.test.js',
        }),
      )

      expect(
        verdicts.map(verdict => [
          verdict.status,
          verdict.killedBy,
          verdict.message,
        ]),
      ).toStrictEqual([['Killed', test, 'Pending test forbidden']])
      expect(
        units[0]!.map(facts =>
          facts?.tests.map(entry => [entry.test, entry.failed, entry.reached]),
        ),
      ).toStrictEqual([[[test, true, true]], [[test, true, true]]])
    },
  )

  it.each(getMochaMajors().filter(major => major !== 10))(
    'reads the tests that --fail-hook-affected-tests fails on Mocha %i after a before each hook failed after the reach',
    async major => {
      let root = await createProject('basic', major)
      let test = path.join(root, 'test/affected.test.js')
      let [reads, writes] = ['reads', 'writes'].map(name =>
        getTestId(root, test, { name: `queries > ${name}`, occurrence: 0 }),
      )

      let { verdicts, units } = await runBasic(
        root,
        ['src/affected.js | condition | true'],
        mochaAdapter({
          command:
            'mocha --no-config --fail-hook-affected-tests test/affected.test.js',
        }),
      )

      expect(
        verdicts.map(verdict => [verdict.status, verdict.killedBy]),
      ).toStrictEqual([['Killed', reads]])
      /**
       * Mocha fails the test after it at once, with no run of the hook, which
       * the unit's own bail cannot stop; the unit reached the mutant before.
       */
      expect(
        units[0]!.map(facts =>
          facts?.tests.map(entry => [
            entry.test,
            entry.failed,
            entry.reached,
            entry.message,
          ]),
        ),
      ).toStrictEqual(
        [0, 1].map(() => [
          [reads, true, true, 'Cannot connect to db://test'],
          [
            writes,
            true,
            true,
            'Test skipped due to failure in hook ""before each" hook for "reads"": Cannot connect to db://test',
          ],
        ]),
      )
    },
  )

  it('runs the .only tests of its own test file in a unit, and the root-level hooks of a test file in its own units only, which a .only in another file leaves running', async () => {
    let root = await createProject('crossfile')
    let only = getTestId(root, path.join(root, 'test/only.spec.js'), {
      name: 'O > o1 (only)',
      occurrence: 0,
    })
    let hooked = getTestId(root, path.join(root, 'test/roothook.spec.js'), {
      name: 'R > r1 runs after the root hook of its own file',
      occurrence: 0,
    })

    /**
     * The other test files fail alone, and the rc file names them.
     */
    let { verdicts } = await runBasic(
      root,
      [
        'src/pair.js | number-literal | 1',
        'src/pair.js | number-literal | 2',
        'src/mark.js | boolean-literal | false',
      ],
      mochaAdapter({
        command: 'mocha --no-config test/only.spec.js test/roothook.spec.js',
      }),
    )

    expect(
      verdicts.map(verdict => [
        verdict.status,
        verdict.killedBy,
        verdict.coveredBy,
      ]),
    ).toStrictEqual([
      ['Killed', only, [only]],
      ['NoCoverage', null, []],
      ['Killed', hooked, [hooked]],
    ])
  })
})
