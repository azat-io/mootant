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
import { readFile, rename, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { hashEnvironment } from '../../../adapters/shared/hash-environment'
import { createDryRunRequest } from '../../helpers/create-dry-run-request'
import { meetsBabelEngines } from '../../helpers/meets-babel-engines'
import { createMochaScope } from '../../helpers/create-mocha-scope'
import { getTestId } from '../../../adapters/shared/get-test-id'
import { getMochaMajors } from '../../helpers/get-mocha-majors'
import { shortenDryRuns } from '../../helpers/shorten-dry-runs'
import { createBuiltIns } from '../../helpers/create-built-ins'
import { mochaAdapter } from '../../../adapters/mocha/index'
import { buildPreload } from '../../helpers/build-preload'
import { runMutants } from '../../../core/run-mutants'
import { holdPort } from '../../helpers/hold-port'

/* Cspell:words browserslistrc crossfile roothook */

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
let { clearVariables, createProject, cleanUp, start, warn } = createMochaScope()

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
 * Flags of the command that Mocha applies in each unit as in a plain run, each
 * with a test file of the config fixture, the tests its unit ran, each with its
 * name and whether it failed and whether Mocha's own timeout failed it, and the
 * errors of the file, whose load fails when there are any.
 */
const KEPT_FLAGS: {
  tests: [string, boolean, boolean][]
  errors: string[]
  flags: string
  file: string
}[] = [
  {
    tests: [['order > passes after', false, false]],
    file: 'flags/order.spec.js',
    flags: '--grep=passes',
    errors: [],
  },
  {
    tests: [['retry > passes on its second attempt', false, false]],
    file: 'flags/retry.spec.js',
    flags: '--retries=1',
    errors: [],
  },
  {
    tests: [['slow > waits 200 ms', true, true]],
    file: 'flags/slow.spec.js',
    flags: '--timeout=50',
    errors: [],
  },
  {
    tests: [
      ['order > fails first', true, false],
      ['order > passes after', true, false],
    ],
    file: 'flags/order.spec.js',
    flags: '--async-only',
    errors: [],
  },
  {
    /**
     * Mootant's own globals exist before Mocha's runner, or are symbols.
     */
    tests: [['b > runs', false, false]],
    flags: '--check-leaks',
    file: 'spec/b.spec.js',
    errors: [],
  },
  {
    errors: ['`.only` forbidden by --forbid-only'],
    file: 'flags/only.spec.js',
    flags: '--forbid-only',
    tests: [],
  },
  {
    /**
     * The file never calls `run()`, so the process ends before Mocha runs a
     * test, having printed nothing.
     */
    errors: ['Mocha exited with code 0 before it ran a test.'],
    file: 'flags/delay.spec.js',
    flags: '--delay',
    tests: [],
  },
  {
    /**
     * Mocha throws the error of the open test again, which ends the process.
     */
    errors: ['The test process exited with code 7 before the test file ended.'],
    file: 'flags/uncaught.spec.js',
    flags: '--allow-uncaught',
    tests: [],
  },
]

/**
 * Flags of the command that change only how Mocha exits, never what the unit of
 * a test file records: under `--pass-on-failing-test-suite` plain Mocha exits
 * with 0 though a test failed, and under `--exit` it exits at its end, after
 * the reporter wrote it.
 */
const EXIT_FLAGS = [
  '--pass-on-failing-test-suite',
  '--posix-exit-codes',
  '--exit',
]

/**
 * Variables that Mocha's own modules read by name in the unit of a test file
 * that reads none, by major, under the variables that `clearVariables` sets:
 * `fs.realpath`'s old code reads `NODE_DEBUG`, yargs-parser reads
 * `YARGS_MIN_NODE_VERSION` and chokidar 3 reads
 * `CHOKIDAR_PRINT_FSEVENTS_REQUIRE_ERROR` where fsevents does not load, off
 * macOS, on 10; picocolors reads `NO_COLOR` on 11, and minimatch reads
 * `__MINIMATCH_TESTING_PLATFORM__` on 11 and 12.
 */
const MOCHA_READS = {
  10: [
    ...(process.platform === 'darwin' ?
      []
    : ['CHOKIDAR_PRINT_FSEVENTS_REQUIRE_ERROR']),
    'NODE_DEBUG',
    'YARGS_MIN_NODE_VERSION',
  ],
  11: ['NO_COLOR', 'YARGS_MIN_NODE_VERSION', '__MINIMATCH_TESTING_PLATFORM__'],
  12: ['__MINIMATCH_TESTING_PLATFORM__'],
}

describe('mochaAdapter', { timeout: 60_000 }, () => {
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

  it('reports the tests and files of a dry run with their durations, the switched files it served, what a test writes to stdout and stderr with its file, and the end of its unit', async () => {
    let root = await createProject('logging')
    let { session, output, files, ends } = await start(root)
    let source = path.join(root, 'src/greet.js')
    let test = path.join(root, 'test/greet.test.js')
    let original = await readFile(source, 'utf8')
    files.push({ switched: `${original}\n`, file: source, original })

    let dry = await session.dryRun(createDryRunRequest({ related: [source] }))
    let [entry] = dry.files

    expect(
      dry.tests.map(found => [
        found.id,
        found.name,
        found.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual(
      ['greet > greets by name', 'greet > greets later'].map(name => [
        getTestId(root, test, { occurrence: 0, name }),
        name,
        [false],
      ]),
    )
    expect(dry.tests[1]!.tries[0]!.duration).toBeGreaterThanOrEqual(20)
    expect(dry.files).toMatchObject([
      { loadFailed: false, file: test, errors: [] },
    ])
    expect(entry!.loadDuration).toBeGreaterThan(0)
    expect(entry!.hookDuration).toBeGreaterThanOrEqual(40)
    expect(entry!.environment).not.toContain('*')
    expect(dry).toMatchObject({ served: [source], mismatched: [] })
    expect(output.map(chunk => chunk.file)).toStrictEqual(
      output.map(() => test),
    )
    expect(output.map(chunk => chunk.text).join('')).toContain(
      'greeting on stdout\n',
    )
    expect(output.map(chunk => chunk.text).join('')).toContain(
      'greeting on stderr\n',
    )
    expect(ends.count).toBe(1)
  })

  it.each(getMochaMajors())(
    "records none of the variables that differ from one terminal or shell to another as Mocha %i's command line reads them, but the test code's own reads of them",
    async major => {
      vi.stubEnv('TERM_PROGRAM', 'Hyper')
      vi.stubEnv('SHELL', '/bin/bash')
      vi.stubEnv('_', '/usr/bin/env')
      let root = await createProject('variables', major)
      let { session } = await start(root)
      let files = ['test/quiet.test.js', 'test/shell.test.js'].map(name =>
        path.join(root, name),
      )

      let dry = await session.dryRun(
        createDryRunRequest({
          files: files.map(file => ({ project: '', file })),
        }),
      )

      expect(
        dry.files.map(entry => [entry.file, entry.environment]),
      ).toStrictEqual([
        [files[0], MOCHA_READS[major]],
        [
          files[1],
          [
            ...MOCHA_READS[major],
            'SHELL',
            'TERM_PROGRAM',
            'ZSH_NAME',
            '_',
          ].toSorted(),
        ],
      ])
    },
  )

  it.each(getMochaMajors())(
    'records the variables that a JS rc file and a --require module read as Mocha %i merges the options and loads the module',
    async major => {
      vi.stubEnv('TERM_PROGRAM', 'Hyper')
      vi.stubEnv('SHELL', '/bin/bash')
      let root = await createProject('variables', major)
      let { session } = await start(root, {
        command: 'mocha --config rc/shell.cjs --require ./support/terminal.cjs',
      })
      let file = path.join(root, 'test/quiet.test.js')

      let dry = await session.dryRun(
        createDryRunRequest({ files: [{ project: '', file }] }),
      )

      expect(dry.files.map(entry => entry.environment)).toStrictEqual([
        [...MOCHA_READS[major], 'SHELL', 'TERM_PROGRAM'].toSorted(),
      ])
    },
  )

  it('serves CommonJS sources that a require hook compiles from what it reads, under tsx/cjs and under a hook of the project', async () => {
    let root = await createProject('loaders')
    let { session, files } = await start(root)
    let sources = ['src/double.ts', 'src/half.js'].map(name =>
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

    let dry = await session.dryRun(createDryRunRequest({ related: sources }))

    expect(dry).toMatchObject({ served: sources, mismatched: [] })
    expect(
      dry.tests.map(found => [
        found.name,
        found.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([
      ['double > doubles a number', [false]],
      ['half > halves a number', [false]],
      ['half > is compiled by the hook of the project', [false]],
    ])
  })

  it.runIf(typescript)(
    'serves the sources of every loader of a project but those that a hook compiles from a Buffer, which it reports mismatched',
    async () => {
      let root = await createProject('loaders')
      let { session, files } = await start(root)
      let sources = [
        'src/double.ts',
        'src/half.js',
        'src/quarter.mts',
        'src/third.cjs',
        'src/triple.js',
      ].map(name => path.join(root, name))
      files.push(
        ...(await Promise.all(
          sources.map(async file => {
            let original = await readFile(file, 'utf8')
            return { switched: `${original}\n`, original, file }
          }),
        )),
      )

      let dry = await session.dryRun(createDryRunRequest({ related: sources }))

      expect(dry).toMatchObject({
        served: sources.filter(file => !file.endsWith('.cjs')),
        mismatched: [path.join(root, 'src/third.cjs')],
      })
      expect(
        dry.tests.flatMap(found => found.tries.map(attempt => attempt.failed)),
      ).not.toContain(true)
      expect(dry.files.map(entry => entry.loadFailed)).not.toContain(true)
    },
  )

  it.each([
    ['transpile-only', { TS_NODE_TRANSPILE_ONLY: 'true' }],
    ['with its type check', {}],
    ['strict', { TS_NODE_PROJECT: 'tsconfig.strict.json' }],
  ])(
    'serves a TypeScript source that ts-node compiles %s from what it reads',
    async (_, environment) => {
      let root = await createProject('ts-node')
      let { session, files } = await start(root, { env: environment })
      let source = path.join(root, 'src/price.ts')
      let original = await readFile(source, 'utf8')
      files.push({ switched: `${original}\n`, file: source, original })

      let dry = await session.dryRun(createDryRunRequest({ related: [source] }))

      expect(dry).toMatchObject({ served: [source], mismatched: [] })
      expect(
        dry.tests.map(found => [
          found.name,
          found.tries.map(attempt => attempt.failed),
        ]),
      ).toStrictEqual([
        ['price > multiplies the quantity by the unit price', [false]],
      ])
    },
  )

  it.runIf(babel)(
    'serves CommonJS sources that @babel/register 8 compiles in its worker thread from what the loader read: .js files, a .cjs file and a .js file of a "type": "commonjs" package',
    async () => {
      let root = await createProject('babel')
      let { session, files } = await start(root)
      let sources = [
        'src/average.js',
        'src/commonjs/scale.js',
        'src/ratio.cjs',
        'src/total.js',
      ].map(name => path.join(root, name))
      files.push(
        ...(await Promise.all(
          sources.map(async file => {
            let original = await readFile(file, 'utf8')
            return { switched: `${original}\n`, original, file }
          }),
        )),
      )

      let dry = await session.dryRun(createDryRunRequest({ related: sources }))

      expect(dry).toMatchObject({ served: sources, mismatched: [] })
      expect(
        dry.tests.map(found => [
          found.name,
          found.tries.map(attempt => attempt.failed),
        ]),
      ).toStrictEqual([
        ['average > averages in a child process', [false]],
        ['average > averages the values', [false]],
        ['average > is compiled by Babel', [false]],
        ['ratio > divides the part by the whole', [false]],
        ['ratio > is compiled by Babel', [false]],
        ['scale > multiplies by the factor', [false]],
        ['scale > is compiled by Babel', [false]],
        ['total > adds the values', [false]],
        ['total > is compiled by Babel', [false]],
      ])
    },
  )

  it.runIf(babel)(
    "gives no dependencies to a test file whose unit compiled through @babel/register 8's worker thread, and lists Babel's project-wide config files in the root and above it and BABEL_ENV in the session's inputs",
    async () => {
      vi.stubEnv('BABEL_ENV', 'test')
      let root = await createProject('babel')
      let { session } = await start(root)
      let file = path.join(root, 'test/scale.test.js')

      let dry = await session.dryRun(
        createDryRunRequest({ files: [{ project: '', file }] }),
      )
      let inputs = await session.cacheInputs!()

      expect(dry.files[0]!.dependencies).toBeNull()
      expect(inputs.files).toStrictEqual(
        expect.arrayContaining([
          path.join(path.dirname(root), 'babel.config.js'),
          path.join(path.dirname(root), 'package.json'),
          path.join(root, 'babel.config.json'),
          path.join(root, '.browserslistrc'),
        ]),
      )
      expect(inputs.settings).toMatchObject({
        babelEnv: hashEnvironment({ BABEL_ENV: 'test' })['BABEL_ENV'],
      })
    },
  )

  it('serves the sources that ES module tests import: a .mjs file, a .js file of a module package and one that awaits at its top level', async () => {
    let root = await createProject('esm')
    let { session, files } = await start(root)
    let sources = ['src/scale.mjs', 'src/settings.js', 'src/total.js'].map(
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

    let dry = await session.dryRun(createDryRunRequest({ related: sources }))

    expect(dry).toMatchObject({ served: sources, mismatched: [] })
    expect(
      dry.tests.map(found => [
        found.name,
        found.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([
      ['scale > multiplies by the factor', [false]],
      ['scale > tells a factor that shrinks', [false]],
      ['settings > takes the retries given', [false]],
      ['settings > falls back to the default retries', [false]],
      ['total > adds the values', [false]],
    ])
  })

  it('passes a test file that defines no test, as plain Mocha does', async () => {
    let root = await createProject('empty')
    let { session } = await start(root)
    let file = path.join(root, 'test/empty.test.js')

    let dry = await session.dryRun(
      createDryRunRequest({
        files: [{ project: '', file }],
        instrumented: false,
      }),
    )

    expect(
      dry.files.map(entry => [entry.file, entry.loadFailed, entry.errors]),
    ).toStrictEqual([[file, false, []]])
    expect(dry.tests).toStrictEqual([])
  })

  it('runs the .only tests of a test file in its own unit, where a .only in another file changes nothing', async () => {
    let root = await createProject('crossfile')
    let { session } = await start(root)
    let names = ['global', 'installs', 'needs', 'only', 'roothook']

    let dry = await session.dryRun(
      createDryRunRequest({
        files: names.map(name => ({
          file: path.join(root, `test/${name}.spec.js`),
          project: '',
        })),
        instrumented: false,
      }),
    )

    expect(
      dry.tests.map(test => [
        path.relative(root, test.file),
        test.name,
        test.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([
      [
        'test/global.spec.js',
        'G > g1 needs the global of installs.spec.js',
        [true],
      ],
      ['test/installs.spec.js', 'I > i1', [false]],
      [
        'test/needs.spec.js',
        'N > n1 needs the root hook of roothook.spec.js',
        [true],
      ],
      ['test/only.spec.js', 'O > o1 (only)', [false]],
      [
        'test/roothook.spec.js',
        'R > r1 runs after the root hook of its own file',
        [false],
      ],
    ])
  })

  it('runs the hooks of a root hook plugin that the rc file requires in the unit of a test file, and the root-level hooks of a test file in its own units only', async () => {
    let root = await createProject('crossfile')
    let { session } = await start(root)
    let names = ['needs', 'plugin', 'roothook']

    let dry = await session.dryRun(
      createDryRunRequest({
        files: names.map(name => ({
          file: path.join(root, `test/${name}.spec.js`),
          project: '',
        })),
      }),
    )

    expect(
      dry.tests.map(test => [
        path.relative(root, test.file),
        test.name,
        test.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([
      [
        'test/needs.spec.js',
        'N > n1 needs the root hook of roothook.spec.js',
        [true],
      ],
      ['test/plugin.spec.js', 'P > p1 needs the root hook plugin', [false]],
      [
        'test/roothook.spec.js',
        'R > r1 runs after the root hook of its own file',
        [false],
      ],
    ])
  })

  it.each(KEPT_FLAGS)(
    'applies $flags in the unit of $file, as plain Mocha does',
    async ({ errors, flags, tests, file }) => {
      let root = await createProject('config')
      let { session } = await start(root, { command: `mocha ${flags} ${file}` })

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [{ file: path.join(root, file), project: '' }],
        }),
      )

      expect(
        dry.tests.map(found => [
          found.name,
          found.tries[0]!.failed,
          found.tries[0]!.timedOut,
        ]),
      ).toStrictEqual(tests)
      expect(
        dry.files.map(entry => [entry.loadFailed, entry.errors]),
      ).toStrictEqual([[errors.length > 0, errors]])
    },
  )

  it.each(EXIT_FLAGS)(
    'reads the facts that flags/order.spec.js gives without flags under %s, which changes only how Mocha exits',
    async flags => {
      let root = await createProject('config')
      let file = path.join(root, 'flags/order.spec.js')
      let { session } = await start(root, {
        command: `mocha ${flags} flags/order.spec.js`,
      })

      let dry = await session.dryRun(
        createDryRunRequest({ files: [{ project: '', file }] }),
      )

      expect(
        dry.tests.map(found => [
          found.name,
          found.tries[0]!.failed,
          found.tries[0]!.timedOut,
        ]),
      ).toStrictEqual([
        ['order > fails first', true, false],
        ['order > passes after', false, false],
      ])
      expect(
        dry.files.map(entry => [entry.loadFailed, entry.errors]),
      ).toStrictEqual([[false, []]])
    },
  )

  it('overrides parallel mode and bail of the options, with a warning for each, and runs the tests of a file after one failed', async () => {
    let root = await createProject('config')
    let file = path.join(root, 'flags/order.spec.js')
    let { session } = await start(root, {
      command: 'mocha --config rc/overridden.json flags/order.spec.js',
    })

    let dry = await session.dryRun(
      createDryRunRequest({ files: [{ project: '', file }] }),
    )

    expect(session.diagnostics).toStrictEqual([
      warn(
        'mootant runs each test file in a process of its own, so --parallel of the Mocha options is overridden.',
      ),
      warn(
        'mootant runs every test of a file, so --bail of the Mocha options is overridden; an isolated unit still stops at its first failure after the mutant is reached.',
      ),
    ])
    expect(
      dry.tests.map(found => [
        found.name,
        found.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([
      ['order > fails first', [true]],
      ['order > passes after', [false]],
    ])
  })

  it('replaces the reporter of the command with its own, which ignores the reporter options', async () => {
    let root = await createProject('config')
    let file = path.join(root, 'flags/order.spec.js')
    let { session } = await start(root, {
      command:
        'mocha --reporter=json --reporter-option=output=report.json flags/order.spec.js',
    })

    let dry = await session.dryRun(
      createDryRunRequest({ files: [{ project: '', file }] }),
    )

    expect(
      dry.tests.map(found => [
        found.name,
        found.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([
      ['order > fails first', [true]],
      ['order > passes after', [false]],
    ])
    expect(existsSync(path.join(root, 'report.json'))).toBe(false)
  })

  it('fails the load of a test file without tests under failZero of a JS rc file, as under --fail-zero, with what to change', async () => {
    let root = await createProject('config')
    let file = path.join(root, 'flags/none.spec.js')
    let { session } = await start(root, {
      command: 'mocha --config rc/fail-zero.js flags/none.spec.js',
    })

    let dry = await session.dryRun(
      createDryRunRequest({ files: [{ project: '', file }] }),
    )

    expect(dry.tests).toStrictEqual([])
    expect(
      dry.files.map(entry => [entry.loadFailed, entry.errors]),
    ).toStrictEqual([
      [
        true,
        [
          'Mocha found no test in flags/none.spec.js, and --fail-zero fails such a run; keep files without tests out of the spec, or leave --fail-zero out.',
        ],
      ],
    ])
  })

  it('fails the load of a test file with what Mocha printed when it prints its version and exits before it runs tests, as under --version', async () => {
    let root = await createProject('config')
    let file = path.join(root, 'flags/order.spec.js')
    let { session } = await start(root, {
      command: 'mocha --version flags/order.spec.js',
    })

    let dry = await session.dryRun(
      createDryRunRequest({ files: [{ project: '', file }] }),
    )

    expect(dry.tests).toStrictEqual([])
    expect(
      dry.files.map(entry => [entry.loadFailed, entry.errors]),
    ).toStrictEqual([[true, [session.version]]])
  })

  it.each([
    {
      flags: '--config rc/node-require.json',
      file: 'flags/hooked.spec.js',
      binary: 'mocha',
      failed: false,
      major: 12,
    },
    {
      flags: '--config rc/node-require.json',
      file: 'flags/hooked.spec.js',
      binary: '_mocha',
      failed: true,
      major: 11,
    },
    {
      file: 'flags/gc.spec.js',
      flags: '--expose-gc',
      binary: 'mocha',
      failed: false,
      major: 12,
    },
    {
      file: 'flags/gc.spec.js',
      flags: '--expose-gc',
      binary: '_mocha',
      failed: true,
      major: 11,
    },
  ] as const)(
    "puts the Node options of $flags on Node's command line under mocha, and leaves them where they stand under _mocha, as plain Mocha does: $binary of Mocha $major",
    async ({ binary, failed, flags, major, file }) => {
      let root = await createProject('config', major)
      let { session } = await start(root, {
        command: `${binary} ${flags} ${file}`,
      })

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [{ file: path.join(root, file), project: '' }],
        }),
      )

      expect(
        dry.tests.flatMap(found => found.tries.map(attempt => attempt.failed)),
      ).toStrictEqual([failed])
    },
  )

  it.each(
    getMochaMajors().flatMap(major => [
      {
        command: 'mocha --config rc/gc.cjs --expose-gc test/math.test.js',
        tests: [['math > base adds one', [false]]],
        file: 'test/math.test.js',
        major,
      },
      {
        command:
          'mocha --config rc/focus.cjs --node-option env-file=focus.env test/math.test.js',
        tests: [['math > base adds one', [false]]],
        file: 'test/math.test.js',
        major,
      },
      {
        tests: [['suite > sees the variable the rc file set', [false]]],
        command: 'mocha --config rc/suite.cjs test/suite.test.js',
        file: 'test/suite.test.js',
        major,
      },
    ]),
  )(
    "runs the units with the arguments and the rc file's variables that bin/mocha.js hands the child it spawns, so the rc file runs once, without the Node flags it moves, as plain Mocha $major runs it: $command",
    async ({ command, major, tests, file }) => {
      let root = await createProject('spawn', major)
      let { session } = await start(root, { command })

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [{ file: path.join(root, file), project: '' }],
        }),
      )

      expect(
        dry.tests.map(found => [
          found.name,
          found.tries.map(attempt => attempt.failed),
        ]),
      ).toStrictEqual(tests)
    },
  )

  it.each(getMochaMajors())(
    'runs the units as the child that bin/mocha.js spawns, without the Node flags of the command and with the variables the parent set, which the module of NODE_OPTIONS reads again, as plain Mocha %i runs it',
    async major => {
      let root = await createProject('spawn', major)
      let { session } = await start(root, {
        command:
          "NODE_OPTIONS='--require ./count.cjs' node -r ./own.cjs node_modules/mocha/bin/mocha.js --expose-gc parent/parent.test.js",
      })

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [
            { file: path.join(root, 'parent/parent.test.js'), project: '' },
          ],
        }),
      )

      expect(
        dry.tests.map(found => [
          found.name,
          found.tries.map(attempt => attempt.failed),
        ]),
      ).toStrictEqual([
        [
          'parent > sees the variable that a Node flag of the command set',
          [false],
        ],
        [
          'parent > runs without the module that a Node flag of the command loads',
          [false],
        ],
        [
          'parent > runs the module of NODE_OPTIONS again on the variable it set',
          [false],
        ],
      ])
    },
  )

  it.each(
    getMochaMajors().flatMap(major => [
      {
        command: 'mocha --node-option env-file=early.env early/early.test.js',
        major,
      },
      {
        command:
          'node --env-file=early.env node_modules/mocha/bin/mocha.js early/early.test.js',
        major,
      },
    ]),
  )(
    "runs mootant's preload before the module that the NODE_OPTIONS of an env file requires, so the source it loads is served and the file it reads is a dependency, where plain Mocha $major runs that module first: $command",
    async ({ command, major }) => {
      let root = await createProject('spawn', major)
      let { session, files } = await start(root, { command })
      let source = path.join(root, 'src/early.js')
      let original = await readFile(source, 'utf8')
      files.push({ switched: `${original}\n`, file: source, original })

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [
            { file: path.join(root, 'early/early.test.js'), project: '' },
          ],
          related: [source],
        }),
      )

      expect(dry).toMatchObject({ served: [source], mismatched: [] })
      expect(
        dry.files.map(entry => [
          path.relative(root, entry.file),
          entry.dependencies?.includes(path.join(root, 'data/early.txt')),
          entry.loadFailed,
        ]),
      ).toStrictEqual([['early/early.test.js', true, false]])
      expect(
        dry.tests.map(found => [
          found.name,
          found.tries.map(attempt => attempt.failed),
        ]),
      ).toStrictEqual([
        ['early > labels a big value', [false]],
        [
          'early > labels the limit small while the data file says strict',
          [false],
        ],
      ])
    },
  )

  it("leaves --inspect out of Mocha's words, as bin/mocha.js leaves it out of its child's, and off Node's command line with a warning, and starts no debugger", async () => {
    let root = await createProject('config')
    let file = path.join(root, 'spec/b.spec.js')
    let { session, output } = await start(root, {
      command: 'mocha --inspect=0 spec',
    })

    let dry = await session.dryRun(
      createDryRunRequest({ files: [{ project: '', file }] }),
    )

    expect(session.diagnostics).toStrictEqual([
      warn('mootant ignores --inspect=0 of the Mocha options.'),
    ])
    expect(
      dry.tests.map(found => [
        found.name,
        found.tries.map(attempt => attempt.failed),
      ]),
    ).toStrictEqual([['b > runs', [false]]])
    expect(output.map(chunk => chunk.text).join('')).not.toContain(
      'Debugger listening',
    )
  })

  it.each([
    {
      flags: '--inspect=0 --timeout=50',
      warning: '--inspect=0',
      binary: 'mocha',
      failed: false,
      major: 12,
    },
    {
      flags: '--timeout=50 --node-option=inspect',
      warning: '--inspect',
      binary: 'mocha',
      failed: false,
      major: 12,
    },
    {
      flags: '--timeout=50 --node-option=inspect=0',
      warning: '--inspect=0',
      binary: 'mocha',
      failed: true,
      major: 12,
    },
    {
      flags: '--timeout=50 --node-option=inspect',
      warning: '--inspect',
      binary: 'mocha',
      failed: false,
      major: 10,
    },
    {
      flags: '--inspect=0 --timeout=50',
      binary: '_mocha',
      warning: null,
      failed: true,
      major: 11,
    },
  ] as const)(
    "turns Mocha's timeouts off in the unit only where plain Mocha does, so a test slower than the timeout fails or passes: $flags of $binary on Mocha $major",
    async ({ warning, binary, failed, flags, major }) => {
      let root = await createProject('config', major)
      let file = path.join(root, 'flags/slow.spec.js')
      let { session } = await start(root, {
        command: `${binary} ${flags} flags/slow.spec.js`,
      })

      let dry = await session.dryRun(
        createDryRunRequest({ files: [{ project: '', file }] }),
      )

      expect(session.diagnostics).toStrictEqual(
        warning === null ?
          []
        : [warn(`mootant ignores ${warning} of the Mocha options.`)],
      )
      expect(
        dry.tests.map(found => [
          found.name,
          found.tries[0]!.failed,
          found.tries[0]!.timedOut,
        ]),
      ).toStrictEqual([['slow > waits 200 ms', failed, failed]])
    },
  )

  it('runs only its own test file in each unit when MOCHA_OPTIONS names the spec', async () => {
    let root = await createProject('config')
    vi.stubEnv('MOCHA_OPTIONS', '--spec spec --spec test')
    let { session } = await start(root, { command: 'mocha' })
    let files = ['spec/b.spec.js', 'test/a.test.js'].map(name =>
      path.join(root, name),
    )

    let dry = await session.dryRun(
      createDryRunRequest({
        files: files.map(file => ({ project: '', file })),
      }),
    )

    await expect(session.listTestFiles()).resolves.toStrictEqual(files)
    expect(
      dry.tests.map(found => [path.relative(root, found.file), found.name]),
    ).toStrictEqual([
      ['spec/b.spec.js', 'b > runs'],
      ['test/a.test.js', 'a > runs'],
    ])
  })

  it('stops on a test file that fails to load without mutants', async () => {
    let root = await createProject('broken')

    await expect(
      runMutants({
        builtIns: createBuiltIns('mocha', mochaAdapter()),
        paths: ['src'],
        concurrency: 1,
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(
      'Tests fail without mutants; fix them first (1 test file):\n  test/parse.test.js: fails outside its tests: Missing fixture data',
    )
  })

  it("stops with Mocha's message when test processes exit before Mocha runs the tests, as a failing --require makes them", async () => {
    let root = await createProject('broken')
    vi.stubEnv('MOCHA_OPTIONS', '--require ./setup.js')

    await expect(
      runMutants({
        builtIns: createBuiltIns('mocha', mochaAdapter()),
        paths: ['src'],
        concurrency: 1,
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(
      'Tests fail without mutants; fix them first (1 test file):\n  test/parse.test.js: fails outside its tests: Error: Missing setup data',
    )
  })

  it('stops on a test that hangs without mutants and names it with the time it had', async () => {
    let root = await createProject('stuck')

    await expect(
      runMutants({
        builtIns: createBuiltIns(
          'mocha',
          shortenDryRuns(mochaAdapter(), { file: 3000, test: 500 }),
        ),
        paths: ['src'],
        concurrency: 1,
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(
      'Tests hang without mutants: "waits forever" in test/wait.test.js did not finish, and its worker was stopped after 0.5 s plus the Mocha timeout of the test and of each of its hooks as they started, not counting a this.timeout() inside their bodies; if they need longer, set a larger this.timeout() in their describe, or raise --timeout where no describe sets one.',
    )
  })

  it.each(getMochaMajors())(
    'gives each attempt of a test that Mocha %i retries the budget of a test, with its timeout or without one',
    async major => {
      let root = await createProject('retried', major)
      let { session } = await start(root)
      let files = ['test/no-timeout.test.js', 'test/timeout.test.js'].map(
        name => path.join(root, name),
      )

      let dry = await session.dryRun(
        createDryRunRequest({
          files: files.map(file => ({ project: '', file })),
          timeouts: { file: 3000, test: 500 },
        }),
      )

      expect(dry.hung).toStrictEqual([])
      expect(
        dry.tests.map(found => [
          found.name,
          found.tries.map(attempt => attempt.failed),
        ]),
      ).toStrictEqual([
        ['retried without a timeout > passes on its sixth attempt', [false]],
        [
          'retried with a timeout > passes after the attempts that Mocha timed out',
          [false],
        ],
      ])
    },
  )

  it('stops when test processes end before mootant sets up its module hooks', async () => {
    let root = await createProject('logging')
    let adapter = mochaAdapter()
    let moved = `${preload.path}.moved`

    /**
     * The session's own inspect needs the preload, so it goes away only while
     * the dry runs start their test processes.
     */
    await expect(
      runMutants({
        builtIns: createBuiltIns('mocha', {
          ...adapter,
          start: async context => {
            let session = await adapter.start(context)
            return {
              ...session,
              dryRun: async request => {
                await rename(preload.path, moved)
                try {
                  return await session.dryRun(request)
                } finally {
                  await rename(moved, preload.path)
                }
              },
            }
          },
        }),
        paths: ['src'],
        concurrency: 1,
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(
      'The test process of test/greet.test.js exited with code 1 before mootant set up its module hooks.',
    )
  })

  it("stops when test files fail alone and without mutants but pass in the project's whole run, and names them", async () => {
    let root = await createProject('crossfile')
    /**
     * A .only in another file keeps every other test out of the whole run, so
     * the files would not pass there.
     */
    await rm(path.join(root, 'test/only.spec.js'))

    await expect(
      runMutants({
        builtIns: createBuiltIns('mocha', mochaAdapter()),
        paths: ['src'],
        concurrency: 1,
        cache: false,
        cwd: root,
      }),
    ).rejects.toThrow(
      "test/global.spec.js and test/needs.spec.js fail when Mocha runs each file alone, as mootant does, but pass in the project's whole run. Either they need another test file, its root-level hooks or globals it installs: load what they need with --file in the mocha adapter's command, or make each file pass alone. Or they share a port, a path or global fixtures with files that run at the same time: set --concurrency 1.",
    )
  })

  describe.each(getMochaMajors())('global fixtures on Mocha %i', major => {
    it.each([
      ['passes', {}],
      ['ends the process in its global teardown', { STOCK_TEARDOWN: 'exit' }],
    ])(
      'runs global setup before the tests of a dry run that %s, and closes without errors',
      async (_, variables: Record<string, string>) => {
        let root = await createProject('fixtures', major)
        for (let [name, value] of Object.entries(variables)) {
          vi.stubEnv(name, value)
        }
        let { session } = await start(root)

        let dry = await session.dryRun(
          createDryRunRequest({
            files: [
              { file: path.join(root, 'test/stock.test.js'), project: '' },
            ],
            instrumented: false,
          }),
        )

        expect(
          dry.tests.map(found => [
            found.name,
            found.tries.map(attempt => attempt.failed),
          ]),
        ).toStrictEqual([
          ['stock > holds what global setup filled', [false]],
          ['stock > counts none of a name it lacks', [false]],
        ])
        expect(
          dry.files.map(entry => [entry.loadFailed, entry.errors]),
        ).toStrictEqual([[false, []]])
        await expect(session.close()).resolves.toStrictEqual([])
      },
    )

    it('passes a dry run whose global teardown fails and keeps its error, which closing the session gives', async () => {
      let root = await createProject('fixtures', major)
      vi.stubEnv('STOCK_TEARDOWN', 'fail')
      let { session } = await start(root)

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [{ file: path.join(root, 'test/stock.test.js'), project: '' }],
          instrumented: false,
        }),
      )

      expect(
        dry.tests.flatMap(found => found.tries.map(attempt => attempt.failed)),
      ).toStrictEqual([false, false])
      expect(
        dry.files.map(entry => [entry.loadFailed, entry.errors]),
      ).toStrictEqual([[false, []]])
      await expect(session.close()).resolves.toStrictEqual([
        {
          message:
            "Mocha's global teardown failed in the run of test/stock.test.js: The stock report could not be written.",
          code: 'teardown-failed',
          severity: 'error',
          column: null,
          file: null,
          line: null,
        },
      ])
    })

    it('fails the load of a test file whose global setup fails on a taken port, before any test runs', async () => {
      let root = await createProject('fixtures', major)
      let { port } = await holdPort()
      vi.stubEnv('STOCK_PORT', String(port))
      let { session } = await start(root)

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [{ file: path.join(root, 'test/stock.test.js'), project: '' }],
          instrumented: false,
        }),
      )

      expect(dry.tests).toStrictEqual([])
      expect(
        dry.files.map(entry => [entry.loadFailed, entry.errors]),
      ).toStrictEqual([
        [true, [`listen EADDRINUSE: address already in use :::${port}`]],
      ])
    })

    it('fails the load of a test file whose global setup leaves a listen that fails on a taken port after setup, though its tests pass', async () => {
      let root = await createProject('fixtures', major)
      let { port } = await holdPort()
      vi.stubEnv('STOCK_PORT', String(port))
      vi.stubEnv('STOCK_LISTEN', 'later')
      let { session } = await start(root)

      let dry = await session.dryRun(
        createDryRunRequest({
          files: [{ file: path.join(root, 'test/stock.test.js'), project: '' }],
          instrumented: false,
        }),
      )

      expect(
        dry.tests.flatMap(found => found.tries.map(attempt => attempt.failed)),
      ).toStrictEqual([false, false])
      expect(
        dry.files.map(entry => [entry.loadFailed, entry.errors]),
      ).toStrictEqual([
        [true, [`listen EADDRINUSE: address already in use :::${port}`]],
      ])
    })
  })
})
