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
import { writeFile, readdir, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'

import type { MochaAdapterOptions } from '../../../adapters/mocha/types/mocha-adapter-options'

import { meetsBabelEngines } from '../../helpers/meets-babel-engines'
import { runMochaBothWays } from '../../helpers/run-mocha-both-ways'
import { createMochaScope } from '../../helpers/create-mocha-scope'
import { getMochaMajors } from '../../helpers/get-mocha-majors'
import { buildPreload } from '../../helpers/build-preload'

/* Cspell:words mocharc */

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
let { clearVariables, createProject, cleanUp, warn } = createMochaScope()

/**
 * Whether the Node of this process, which runs the test processes, strips the
 * types of TypeScript files by default, as Node 22.18 and later do: the spec of
 * the `loaders` fixture takes a test of a TypeScript ES module.
 */
let typescript = typeof process.features.typescript === 'string'

/**
 * Whether `@babel/register` 8 runs on the Node of this process, which runs the
 * test processes.
 */
let babel = meetsBabelEngines()

/**
 * Warning of a session whose Mocha options turn parallel mode on.
 */
const PARALLEL_WARNING =
  'mootant runs each test file in a process of its own, so --parallel of the Mocha options is overridden.'

/**
 * Rows on a copy of `basic` with one of its themes, under flags that the other
 * themes must not get. Each names the majors of Mocha that have its flags, the
 * verdicts by hand of the theme's mutants in the order of their listing, which
 * show what the flags change, and the warnings of the session, when its flags
 * give any.
 */
const FLAGGED_ROWS: {
  majors: (10 | 11 | 12)[]
  references: string[]
  warnings?: string[]
  theme: string
  flags: string
}[] = [
  {
    /**
     * The mutant that writes a global fails the test under the flag alone.
     */
    references: ['killed', 'killed', 'survived', 'killed', 'survived'],
    flags: '--check-leaks',
    majors: [12, 11, 10],
    theme: 'leak',
  },
  {
    /**
     * The `after each` hook of the --file fails under two mutants of
     * `checkClean`; a mutant that empties the list leaves the file without
     * tests, which passes.
     */
    references: [
      'killed',
      'killed',
      'killed',
      'survived',
      'killed',
      'killed',
      'killed',
      'survived',
      'survived',
    ],
    flags: '--file=support/cases.js',
    majors: [12, 11, 10],
    theme: 'cases',
  },
  {
    /**
     * The file without tests fails here.
     */
    references: [
      'killed',
      'killed',
      'killed',
      'killed',
      'killed',
      'killed',
      'killed',
      'survived',
      'survived',
    ],
    flags: '--file=support/cases.js --fail-zero',
    majors: [12, 11, 10],
    theme: 'cases',
  },
  {
    /**
     * The flag fails the tests after the one whose hook failed, which changes
     * no verdict.
     */
    references: ['killed', 'killed', 'survived', 'killed', 'killed'],
    flags: '--fail-hook-affected-tests',
    theme: 'affected',
    majors: [12, 11],
  },
  {
    /**
     * The check that is no longer ready becomes a pending test, which fails.
     */
    references: ['killed', 'killed', 'killed'],
    flags: '--forbid-pending',
    majors: [12, 11, 10],
    theme: 'forbid',
  },
  {
    references: ['killed', 'killed', 'killed'],
    majors: [12, 11, 10],
    flags: '--ui=tdd',
    theme: 'tdd',
  },
  {
    references: ['killed', 'killed', 'killed'],
    majors: [12, 11, 10],
    flags: '--ui=qunit',
    theme: 'qunit',
  },
  {
    references: ['killed', 'killed', 'killed'],
    flags: '--ui=exports',
    majors: [12, 11, 10],
    theme: 'exports',
  },
  {
    /**
     * The hooks of the plugin open and check the ledger around the test.
     */
    references: [
      'killed',
      'killed',
      'killed',
      'killed',
      'survived',
      'killed',
      'survived',
    ],
    flags: '--require=support/root-hooks.js',
    majors: [12, 11, 10],
    theme: 'hooks',
  },
  {
    /**
     * Node loads the helper before Mocha in a plain run, and after the preload,
     * which has loaded Mocha, here.
     */
    flags: '--node-option=require=./support/clock.js',
    references: ['killed', 'killed', 'survived'],
    majors: [12, 11, 10],
    theme: 'clock',
  },
  {
    /**
     * Mocha loads the helper after itself both ways.
     */
    references: ['killed', 'killed', 'survived'],
    flags: '--require=./support/clock.js',
    majors: [12, 11, 10],
    theme: 'clock',
  },
  {
    /**
     * The mutant that makes the first attempt wait as long as a later one slows
     * its test past the timeout, which `bin/mocha.js` turns off under
     * --inspect, as the unit does.
     */
    references: [
      'killed',
      'survived',
      'survived',
      'killed',
      'killed',
      'survived',
    ],
    warnings: ['mootant ignores --inspect=0 of the Mocha options.'],
    flags: '--inspect=0 --timeout=50',
    theme: 'backoff',
    majors: [12],
  },
]

/**
 * Options of the run that the config forms give: the spec of `cases` and
 * `leak`, and the flags that change their verdicts.
 */
const CONFIG = {
  spec: ['test/cases.test.js', 'test/leak.test.js'],
  file: 'support/cases.js',
  'check-leaks': true,
  'fail-zero': true,
}

/**
 * Configs of a copy of `basic` with the themes `cases` and `leak`, in forms
 * that the run by hand reads besides the fixture's `.mocharc.json` and plain
 * arguments: each with the words that name it in the row, the files it writes,
 * the options of the adapter and the majors of Mocha whose config loader reads
 * it. Each spec names the test file of `leak`, so a spec that the run by hand
 * kept would add that test to the runs of `cases`, where the mutant that
 * empties the list of cases would then pass. The flags that change verdicts,
 * `--file=support/cases.js`, `--fail-zero` and `--check-leaks`, come from the
 * forms too, so a form that the run by hand lost would change verdicts as
 * well.
 */
const CONFIG_ROWS: {
  files: Record<string, string>
  options: MochaAdapterOptions
  majors: (10 | 11 | 12)[]
  form: string
}[] = [
  {
    files: {
      '.mocharc.cjs': `module.exports = ${JSON.stringify({
        spec: ['test/cases.test.js', 'test/leak.test.js'],
        file: 'support/cases.js',
      })}\n`,
    },
    options: { env: { MOCHA_OPTIONS: '--fail-zero --check-leaks' } },
    form: '.mocharc.cjs and MOCHA_OPTIONS',
    majors: [12, 11, 10],
  },
  {
    /**
     * The command also sets a variable and gives --spec apart from its value.
     */
    files: {
      'rc/manifest.json': JSON.stringify({
        mocha: {
          spec: ['test/cases.test.js', 'test/leak.test.js'],
          'check-leaks': true,
        },
      }),
      'rc/flags.mjs': `export default ${JSON.stringify({
        spec: 'test/leak.test.js',
        file: 'support/cases.js',
        'fail-zero': true,
      })}\n`,
    },
    options: {
      command:
        'TZ=UTC mocha --config=rc/flags.mjs --package=rc/manifest.json --spec test/leak.test.js',
    },
    form: 'an .mjs config and a manifest',
    majors: [12],
  },
  {
    files: { '.mocharc.js': `module.exports = ${JSON.stringify(CONFIG)}\n` },
    form: 'a .mocharc.js of CommonJS',
    majors: [12, 11, 10],
    options: {},
  },
  {
    /**
     * Mocha 10 and 11 read the namespace that `require` gives for an ES module,
     * so its options are lost there.
     */
    files: {
      'package.json': JSON.stringify({
        scripts: { test: 'mocha' },
        name: 'mocha-basic',
        type: 'module',
        private: true,
      }),
      '.mocharc.js': `export default ${JSON.stringify(CONFIG)}\n`,
      'support/package.json': '{ "type": "commonjs" }',
      'test/package.json': '{ "type": "commonjs" }',
      'src/package.json': '{ "type": "commonjs" }',
    },
    form: 'a .mocharc.js ES module under "type": "module"',
    majors: [12],
    options: {},
  },
  {
    files: {
      '.mocharc.jsonc': `// Options of the run.\n${JSON.stringify(CONFIG)}\n`,
    },
    form: '.mocharc.jsonc with a comment',
    majors: [12, 11, 10],
    options: {},
  },
  {
    files: {
      '.mocharc.yaml': [
        'spec:',
        '  - test/cases.test.js',
        '  - test/leak.test.js',
        'file: support/cases.js',
        'check-leaks: true',
        'fail-zero: true',
        '',
      ].join('\n'),
    },
    form: '.mocharc.yaml',
    majors: [12, 11, 10],
    options: {},
  },
  {
    options: { command: 'mocha --config=rc/settings.json' },
    files: { 'rc/settings.json': JSON.stringify(CONFIG) },
    form: 'a JSON file that --config= names',
    majors: [12, 11, 10],
  },
]

/**
 * Leaves some themes in a copy of `basic`: removes the source and test files of
 * the others, so that a row lists and runs the mutants of those themes alone.
 *
 * @param root - Root of the copy.
 * @param themes - Names of the themes, such as `leak` for `src/leak.js` and
 *   `test/leak.test.js`.
 */
async function keepTheme(root: string, ...themes: string[]): Promise<void> {
  await Promise.all(
    ['src', 'test'].map(async directory => {
      let files = await readdir(path.join(root, directory))
      await Promise.all(
        files
          .filter(file => themes.every(theme => !file.startsWith(`${theme}.`)))
          .map(file => rm(path.join(root, directory, file))),
      )
    }),
  )
}

describe('mochaAdapter', () => {
  let built = { remove: () => Promise.resolve(), path: '' }

  beforeAll(async () => {
    built = await buildPreload('mocha')
    preload.path = built.path
  }, 60_000)

  afterAll(async () => {
    await built.remove()
  })

  describe.each(getMochaMajors())('verdict equivalence on Mocha %i', major => {
    beforeEach(clearVariables)

    afterEach(cleanUp)

    it(
      'agrees with mutants applied by hand',
      { timeout: 300_000 },
      async () => {
        let { original, result, rows } = await runMochaBothWays(
          await createProject('basic', major),
        )

        expect(original).toBe(true)
        expect(new Set(rows.map(row => row.reference))).toStrictEqual(
          new Set(['survived', 'Timeout', 'killed']),
        )
        /**
         * Every major gets these rows: Mocha 10, 11 and 12 differ in what a
         * failing global fixture does, and `basic` has none.
         */
        expect(
          rows.flatMap((row, index) => {
            let entry = result.results[index]!
            return row.verdict === row.reference ?
                []
              : [
                  [
                    row.mutant,
                    row.reference,
                    entry.status,
                    entry.cause ?? '-',
                  ].join(' | '),
                ]
          }),
        ).toStrictEqual([
          /**
           * The test waits for a task that never runs, until Mocha's own
           * timeout fails it: a failed test by hand, Timeout here.
           */
          'src/defer.js | comparison-operator | false | killed | Timeout | time-limit',
          'src/defer.js | statement-removal | ; | killed | Timeout | time-limit',
          /**
           * The callback fails two seconds after Mocha's end, so plain Mocha
           * exits with 7, where mootant stopped the process a second after the
           * end.
           */
          'src/expire.js | boolean-literal | false | killed | Survived | -',
          /**
           * The forked child loads the source from disk, which carries the
           * mutant by hand and the original here.
           */
          'src/fork.js | arithmetic-operator | value / value | killed | Survived | -',
          /**
           * `clearInterval` is gone, so plain Mocha waits on the interval and
           * never exits, where mootant stops the process a second after Mocha's
           * end.
           */
          'src/poll.js | statement-removal | ; | Timeout | Survived | -',
          /**
           * The test calls `process.exit(0)`, so plain Mocha passes, where the
           * unit ends before Mocha's end after the reach, twice: a crash.
           */
          'src/quit.js | comparison-operator | true | survived | Killed | crash',
          /**
           * The test waits for a callback that never comes, until Mocha's own
           * timeout fails it.
           */
          'src/reply.js | comparison-operator | message.length > 1 | killed | Timeout | time-limit',
          'src/reply.js | statement-removal | ; | killed | Timeout | time-limit',
          /**
           * Without the function the `after` hook fails and leaves the server
           * open, so plain Mocha waits on it and never exits; mootant reads the
           * hook and stops the process a second after Mocha's end.
           */
          'src/serve.js | statement-removal | ; | Timeout | Killed | hook-error',
          /**
           * The server stays open, so plain Mocha waits on it and never exits,
           * where mootant stops the process a second after Mocha's end.
           */
          'src/serve.js | statement-removal | ; | Timeout | Survived | -',
          'src/visit.js | update-operator | left++ | killed | Timeout | time-limit',
          'src/visit.js | comparison-operator | false | killed | Timeout | time-limit',
        ])
        /**
         * Without the push the test never settles, with nothing open but
         * Mocha's own timer of a test without a timeout, which keeps plain
         * Mocha from exiting: Timeout both ways.
         */
        expect(
          rows.flatMap((row, index) => {
            let entry = result.results[index]!
            return row.mutant.startsWith('src/stall.js') ?
                [[row.reference, entry.status, entry.cause]]
              : []
          }),
        ).toStrictEqual([
          ['killed', 'Killed', 'assertion'],
          ['Timeout', 'Timeout', 'hang'],
        ])
        /**
         * Only the two mutants of `poll` and the one of `stall` that never let
         * their test end hang, each in its unit and in the one that confirms
         * it; a process stopped a second after Mocha's end is no hang.
         */
        expect(
          result.diagnostics
            .map(diagnostic => [diagnostic.code, diagnostic.file].join(' '))
            .toSorted(),
        ).toStrictEqual([
          'worker-hang test/poll.test.js',
          'worker-hang test/poll.test.js',
          'worker-hang test/poll.test.js',
          'worker-hang test/poll.test.js',
          'worker-hang test/stall.test.js',
          'worker-hang test/stall.test.js',
        ])
      },
    )

    it.each(FLAGGED_ROWS.filter(row => row.majors.includes(major)))(
      'agrees with mutants applied by hand under $flags',
      { timeout: 120_000 },
      async ({ warnings = [], references, flags, theme }) => {
        let root = await createProject('basic', major)
        await keepTheme(root, theme)

        let { original, result, rows } = await runMochaBothWays(root, {
          command: `mocha --no-config ${flags} test/${theme}.test.js`,
        })

        expect(original).toBe(true)
        expect(rows.map(row => row.reference)).toStrictEqual(references)
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(result.diagnostics).toStrictEqual(
          warnings.map(message => warn(message)),
        )
      },
    )

    it.each(CONFIG_ROWS.filter(row => row.majors.includes(major)))(
      'agrees with mutants applied by hand when the spec and the flags come from $form',
      { timeout: 120_000 },
      async ({ options, files }) => {
        let root = await createProject('basic', major)
        await keepTheme(root, 'cases', 'leak')
        await rm(path.join(root, '.mocharc.json'))
        await Promise.all(
          Object.entries(files).map(async ([name, text]) => {
            await mkdir(path.dirname(path.join(root, name)), {
              recursive: true,
            })
            await writeFile(path.join(root, name), text)
          }),
        )

        let { original, result, rows } = await runMochaBothWays(root, options)

        expect(original).toBe(true)
        /**
         * The verdicts by hand of `cases` under `--file=support/cases.js
         * --fail-zero`, then those of `leak` under `--check-leaks`, as the
         * flagged rows give them.
         */
        expect(rows.map(row => row.reference)).toStrictEqual([
          'killed',
          'killed',
          'killed',
          'killed',
          'killed',
          'killed',
          'killed',
          'survived',
          'survived',
          'killed',
          'killed',
          'survived',
          'killed',
          'survived',
        ])
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(result.diagnostics).toStrictEqual([])
      },
    )

    it(
      'agrees with mutants applied by hand when the config turns parallel mode on, with the root hook plugin it requires',
      { timeout: 120_000 },
      async () => {
        let root = await createProject('basic', major)
        await keepTheme(root, 'hooks')
        await writeFile(
          path.join(root, '.mocharc.json'),
          JSON.stringify({
            require: 'support/root-hooks.js',
            spec: 'test/*.test.js',
            parallel: true,
          }),
        )

        let { original, result, rows } = await runMochaBothWays(root)

        expect(original).toBe(true)
        /**
         * The hooks of the plugin open and check the ledger around the test, in
         * a worker of Mocha's parallel mode by hand and in the unit here.
         */
        expect(rows.map(row => row.reference)).toStrictEqual([
          'killed',
          'killed',
          'killed',
          'killed',
          'survived',
          'killed',
          'survived',
        ])
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(result.diagnostics).toStrictEqual([warn(PARALLEL_WARNING)])
      },
    )

    it(
      'runs the .only tests of a test file when the config turns parallel mode on, where plain Mocha fails the file',
      { timeout: 120_000 },
      async () => {
        let root = await createProject('basic', major)
        await keepTheme(root, 'only')
        await writeFile(
          path.join(root, '.mocharc.json'),
          JSON.stringify({ spec: 'test/*.test.js', parallel: true }),
        )

        let { original, result, rows } = await runMochaBothWays(root)

        /**
         * The workers of Mocha's parallel mode refuse `.only`, so the file
         * fails by hand with or without a mutant, where the unit runs its
         * `.only` test: what only the other test reaches is killed by hand and
         * survives here, or is not covered.
         */
        expect(original).toBe(false)
        expect(
          rows.flatMap((row, index) => {
            let entry = result.results[index]!
            return row.verdict === row.reference ?
                []
              : [
                  [
                    row.mutant,
                    row.reference,
                    entry.status,
                    entry.cause ?? '-',
                  ].join(' | '),
                ]
          }),
        ).toStrictEqual([
          'src/only.js | statement-removal | ; | killed | Survived | -',
          "src/only.js | string-literal | '' | killed | NoCoverage | -",
        ])
        expect(result.diagnostics).toStrictEqual([warn(PARALLEL_WARNING)])
      },
    )

    it(
      'agrees with mutants applied by hand in ES modules',
      { timeout: 300_000 },
      async () => {
        let { original, result, rows } = await runMochaBothWays(
          await createProject('esm', major),
        )

        expect(original).toBe(true)
        expect(new Set(rows.map(row => row.reference))).toStrictEqual(
          new Set(['survived', 'killed']),
        )
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(result.diagnostics).toStrictEqual([])
      },
    )

    it.runIf(typescript)(
      'agrees with mutants applied by hand under require hooks and type stripping',
      { timeout: 300_000 },
      async () => {
        let { original, result, rows } = await runMochaBothWays(
          await createProject('loaders', major),
        )

        expect(original).toBe(true)
        expect(
          rows.flatMap((row, index) => {
            let entry = result.results[index]!
            return row.verdict === row.reference ?
                []
              : [
                  [
                    row.mutant,
                    row.reference,
                    entry.status,
                    entry.cause ?? '-',
                  ].join(' | '),
                ]
          }),
        ).toStrictEqual([
          /**
           * The hook compiles the file from a Buffer it reads, which mootant
           * cannot switch, so its mutants are not run, where plain Mocha runs
           * the file with each of them.
           */
          'src/third.cjs | statement-removal | ; | killed | Error | -',
          'src/third.cjs | arithmetic-operator | value * 3 | killed | Error | -',
          'src/third.cjs | number-literal | 4 | killed | Error | -',
        ])
        expect(
          result.diagnostics.map(diagnostic => [
            diagnostic.code,
            diagnostic.file,
          ]),
        ).toStrictEqual([['instrument-error', 'src/third.cjs']])
      },
    )

    it.each<{
      env: Record<string, string>
      differences: string[]
      loader: string
    }>([
      {
        env: { TS_NODE_TRANSPILE_ONLY: 'true' },
        loader: 'transpile-only',
        differences: [],
      },
      {
        /**
         * The served text starts with `// @ts-nocheck`, so the mutant that
         * drops a property the type requires runs here and survives, where the
         * type check refuses it by hand.
         */
        differences: [
          'src/price.ts | object-property |  | killed | Survived | -',
        ],
        loader: 'with its type check',
        env: {},
      },
      {
        /**
         * A strict check refuses `[undefined]` in a list of strings by hand
         * too.
         */
        differences: [
          'src/price.ts | array-element | [undefined] | killed | Survived | -',
          'src/price.ts | object-property |  | killed | Survived | -',
        ],
        env: { TS_NODE_PROJECT: 'tsconfig.strict.json' },
        loader: 'strict',
      },
    ])(
      'agrees with mutants applied by hand under ts-node $loader, but for ill-typed mutants',
      { timeout: 300_000 },
      async ({ differences, env }) => {
        let { original, result, rows } = await runMochaBothWays(
          await createProject('ts-node', major),
          { env },
        )

        expect(original).toBe(true)
        expect(
          rows.flatMap((row, index) => {
            let entry = result.results[index]!
            return row.verdict === row.reference ?
                []
              : [
                  [
                    row.mutant,
                    row.reference,
                    entry.status,
                    entry.cause ?? '-',
                  ].join(' | '),
                ]
          }),
        ).toStrictEqual(differences)
        expect(result.diagnostics).toStrictEqual([])
      },
    )

    it.runIf(babel)(
      'agrees with mutants applied by hand under @babel/register 8',
      { timeout: 300_000 },
      async () => {
        let { original, result, rows } = await runMochaBothWays(
          await createProject('babel', major),
        )

        expect(original).toBe(true)
        expect(rows).toStrictEqual(
          rows.map(row => ({ ...row, verdict: row.reference })),
        )
        expect(result.diagnostics).toStrictEqual([])
      },
    )

    it(
      'agrees with mutants applied by hand under global fixtures',
      { timeout: 300_000 },
      async () => {
        let { original, result, rows } = await runMochaBothWays(
          await createProject('fixtures', major),
        )

        expect(original).toBe(true)
        expect(
          rows.flatMap((row, index) => {
            let entry = result.results[index]!
            return row.verdict === row.reference ?
                []
              : [
                  [
                    row.mutant,
                    row.reference,
                    entry.status,
                    entry.cause ?? '-',
                  ].join(' | '),
                ]
          }),
        ).toStrictEqual([
          /**
           * The mutant fails global setup, which a port or a path that another
           * unit holds fails too, so its units give no facts: killed by hand,
           * Error here.
           */
          'src/stock.js | statement-removal | ; | killed | Error | -',
          'src/stock.js | array-element | [undefined] | killed | Error | -',
          'src/stock.js | statement-removal | ; | killed | Error | -',
          'src/stock.js | comparison-operator | stock.items.length >= 0 | killed | Error | -',
          ...(major === 12 ?
            [
              /**
               * The mutant fails only global teardown, which fails a plain run
               * of Mocha 12, where Mocha 10 and 11 hide it; mootant lets it
               * survive on all three.
               */
              'src/stock.js | statement-removal | ; | killed | Survived | -',
              'src/stock.js | comparison-operator | stock.items.length != 1 | killed | Survived | -',
            ]
          : [
              /**
               * Without the push a test fails, and so does global teardown,
               * whose failure keeps Mocha 10 and 11 from calling `done`, so the
               * plain run exits 0 with the failed test; mootant reads the
               * test.
               */
              'src/stock.js | statement-removal | ; | survived | Killed | assertion',
            ]),
        ])
        /**
         * Only the test files that rows of other blocks run alone load these
         * sources, and the project's spec leaves them out.
         */
        expect(
          result.diagnostics.map(diagnostic => [
            diagnostic.code,
            diagnostic.file,
          ]),
        ).toStrictEqual([
          ['never-served', 'src/label.js'],
          ['never-served', 'src/tasks.js'],
        ])
      },
    )
  })
})
