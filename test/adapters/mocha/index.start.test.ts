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
import { writeFile, readFile, mkdtemp, mkdir, cp, rm } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { AdapterContext } from '../../../types/adapter/adapter-context'

import { createMochaScope } from '../../helpers/create-mocha-scope'
import { mochaAdapter } from '../../../adapters/mocha/index'
import { buildPreload } from '../../helpers/build-preload'
import { version } from '../../../package.json'

/* Cspell:words bunfig mocharc */

/**
 * Test files of the glob fixture, at every depth under `test`.
 */
const DEEP = ['test/a.js', 'test/sub/b.js', 'test/sub/deep/c.js']

/**
 * Path of the built preload, set before the first test.
 */
let preload = vi.hoisted(() => ({ path: '' }))

vi.mock(import('../../../adapters/mocha/get-preload-path'), () => ({
  getPreloadPath: () => preload.path,
}))

/**
 * Copies of fixtures of the current test, which `cleanUp` removes.
 */
let {
  createProject: copyProject,
  clearVariables,
  directories,
  cleanUp,
  warn,
} = createMochaScope()

/**
 * Copies a fixture with the given Mocha and makes a work directory.
 *
 * @param major - Major version of Mocha.
 * @param fixture - Directory of the fixture under `test/fixtures/mocha`.
 * @returns Root of the copy and the context of a session in it.
 */
async function createProject(
  major: 10 | 11 | 12,
  fixture = 'config',
): Promise<{ context: AdapterContext; root: string }> {
  let root = await copyProject(fixture, major)
  let work = await mkdtemp(path.join(tmpdir(), 'mootant-work-'))
  directories.push(work)
  return {
    context: { workDirectory: work, concurrency: 2, files: [], root },
    root,
  }
}

/**
 * Reads the version of the Mocha a copy has.
 *
 * @param root - Root of the copy.
 * @returns The version in Mocha's `package.json`.
 */
async function readMochaVersion(root: string): Promise<string> {
  let manifest = JSON.parse(
    await readFile(
      path.join(root, 'node_modules', 'mocha', 'package.json'),
      'utf8',
    ),
  ) as { version: string }
  return manifest.version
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

  it('starts from the test script that calls node_modules/.bin/mocha, without its redirect and with a warning for its lone variable', async () => {
    let { context, root } = await createProject(12)
    let output: string[] = []
    let adapter = mochaAdapter()

    expect(adapter).toMatchObject({
      parallelUnits: true,
      name: 'mocha',
      batch: false,
      version,
    })

    let session = await adapter.start({
      ...context,
      onOutput: text => {
        output.push(text)
      },
      concurrency: 3,
    })

    expect(session).toMatchObject({
      diagnostics: [warn('mootant ignores $MOCHA_FLAGS of the test command.')],
      version: await readMochaVersion(root),
      workers: 3,
    })
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      path.join(root, 'setup.js'),
      path.join(root, 'spec', 'b.spec.js'),
    ])
    expect(output).toStrictEqual([])
    await expect(session.close()).resolves.toStrictEqual([])
  })

  it('takes the command option over the test scripts, with the spec test when nothing gives one, and as many workers as the cores but one', async () => {
    let { context, root } = await createProject(12)

    let session = await mochaAdapter({ command: 'mocha' }).start({
      ...context,
      concurrency: null,
    })

    expect(session).toMatchObject({
      workers: Math.max(1, availableParallelism() - 1),
      diagnostics: [],
    })
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      path.join(root, 'test', 'a.test.js'),
    ])
  })

  it("gives Mocha the variables of the command over those of mootant's process, those of the options over both, and none named MOOTANT_*", async () => {
    let { context, root } = await createProject(12)
    vi.stubEnv('MOOTANT_SPEC', 'test')
    vi.stubEnv('SETUP', 'hook.js')
    vi.stubEnv('SPEC', 'test')

    let session = await mochaAdapter({
      command: 'SETUP=setup.js SPEC=test mocha --config rc/env.cjs',
      env: { SPEC: 'spec' },
    }).start(context)

    await expect(session.listTestFiles()).resolves.toStrictEqual([
      path.join(root, 'rc', 'env.cjs'),
      path.join(root, 'setup.js'),
      path.join(root, 'spec', 'b.spec.js'),
    ])
  })

  it('refuses a test script that runs Mocha twice', async () => {
    let { context, root } = await createProject(12)
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { test: 'mocha spec && mocha test' } }),
    )

    await expect(mochaAdapter().start(context)).rejects.toThrow(
      new Error(
        `The test script test of ${root} runs Mocha 2 times; set the mocha adapter's command option to the Mocha command to mutate against.`,
      ),
    )
  })

  it('runs Mocha without the nyc of the test command, with a warning', async () => {
    let { context, root } = await createProject(12)
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts: { test: 'nyc --reporter=lcov mocha spec' } }),
    )

    let session = await mochaAdapter().start(context)

    expect(session.diagnostics).toStrictEqual([
      warn(
        'mootant runs Mocha without the nyc of the test command, so it collects no coverage and loads none of its --require modules.',
      ),
    ])
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      path.join(root, 'spec', 'b.spec.js'),
    ])
  })

  it('runs Mocha without the c8 of the test command, past the value of its option that names a folder like Mocha', async () => {
    let { context, root } = await createProject(12)
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({
        scripts: { test: 'c8 --reports-dir coverage/mocha mocha' },
      }),
    )

    let session = await mochaAdapter().start(context)

    expect(session.diagnostics).toStrictEqual([
      warn(
        'mootant runs Mocha without the c8 of the test command, so it collects no coverage.',
      ),
    ])
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      path.join(root, 'test', 'a.test.js'),
    ])
  })

  it('refuses Mocha 9', async () => {
    let { context, root } = await createProject(12)
    let mocha = path.join(root, 'node_modules', 'mocha')
    await rm(mocha)
    await mkdir(mocha)
    await writeFile(
      path.join(mocha, 'package.json'),
      JSON.stringify({ version: '9.2.2', name: 'mocha' }),
    )

    await expect(mochaAdapter().start(context)).rejects.toThrow(
      new Error(
        'mootant runs Mocha 10 or later, but this project has Mocha 9.2.2.',
      ),
    )
  })

  it('rejects with what Mocha printed when the inspect fails', async () => {
    let { context, root } = await createProject(12)

    await expect(
      mochaAdapter({ command: 'mocha nothing' }).start(context),
    ).rejects.toThrow(
      new Error(
        `Mocha exited with code 1 before it listed the test files of ${root}:\nError: No test files found: "nothing"`,
      ),
    )
  })

  it.each([
    [
      '--watch',
      'mocha --watch spec',
      'mootant runs each test file once; remove --watch from the Mocha command.',
    ],
    [
      '--dry-run',
      'mocha --dry-run spec',
      'mootant needs the tests to run; remove --dry-run from the Mocha command.',
    ],
    [
      'dryRun of a .mocharc.js',
      'mocha --config rc/.mocharc.js spec',
      'mootant needs the tests to run; remove --dry-run from the Mocha command.',
    ],
  ])('refuses %s', async (_, command, message) => {
    let { context } = await createProject(12)

    await expect(mochaAdapter({ command }).start(context)).rejects.toThrow(
      new Error(message),
    )
  })

  it('warns that parallel mode and bail of the options are overridden', async () => {
    let { context } = await createProject(12)

    let session = await mochaAdapter({
      command: 'mocha --config rc/overridden.json spec',
    }).start(context)

    expect(session.diagnostics).toStrictEqual([
      warn(
        'mootant runs each test file in a process of its own, so --parallel of the Mocha options is overridden.',
      ),
      warn(
        'mootant runs every test of a file, so --bail of the Mocha options is overridden; an isolated unit still stops at its first failure after the mutant is reached.',
      ),
    ])
  })

  it.each([
    ['--config rc/.mocharc.json', []],
    ['--config rc/.mocharc.yml', []],
    ['--config rc/.mocharc.cjs', ['hook.js', 'rc/.mocharc.cjs']],
    ['--package rc/package.json', []],
  ])('reads the spec from %s', async (flags, files) => {
    let { context, root } = await createProject(12)

    let session = await mochaAdapter({ command: `mocha ${flags}` }).start(
      context,
    )

    await expect(session.listTestFiles()).resolves.toStrictEqual(
      [...files, 'spec/b.spec.js'].map(file => path.join(root, file)),
    )
  })

  it.each<{
    files: Record<string, string>
    major: 10 | 11 | 12
    manager: string
    specs: string[]
  }>([
    { specs: ['test/sub/b.js'], manager: 'npm', files: {}, major: 12 },
    ...([10, 11, 12] as const).map(major => ({
      files: { 'yarn.lock': '__metadata:\n  version: 8\n' },
      manager: 'Yarn 2 and later',
      specs: DEEP,
      major,
    })),
    {
      files: {
        'pnpm-workspace.yaml': 'shellEmulator: true\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
      },
      manager: 'pnpm with shellEmulator',
      specs: DEEP,
      major: 12,
    },
    {
      files: {
        'node_modules/.modules.yaml':
          '{\n  "layoutVersion": 5,\n  "packageManager": "pnpm@12.26.0"\n}\n',
        'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
        '.npmrc': 'shell-emulator=true\n',
      },
      manager: 'pnpm 12 that installed node_modules',
      specs: ['test/sub/b.js'],
      major: 12,
    },
    {
      files: { 'bunfig.toml': '[run]\nshell = "bun"\n', 'bun.lock': '{}\n' },
      manager: 'bun with Bun Shell',
      specs: DEEP,
      major: 12,
    },
  ])(
    'reads the unquoted test/**/*.js of the test script as the shell of $manager hands it to Mocha $major: one level under sh, at any depth where Mocha globs it',
    async ({ files, major, specs }) => {
      let { context, root } = await createProject(major, 'glob')
      await Promise.all(
        Object.entries(files).map(([name, text]) =>
          writeFile(path.join(root, name), text),
        ),
      )

      let session = await mochaAdapter().start(context)

      await expect(session.listTestFiles()).resolves.toStrictEqual(
        specs.map(file => path.join(root, file)),
      )
    },
  )

  it.each([
    [12, 'spec/b.spec.js'],
    [11, 'test/a.test.js'],
    [10, 'test/a.test.js'],
  ] as const)(
    'reads an ES module .mocharc.js as Mocha %i does: Mocha 12 takes its default export, and Mocha 10 and 11 lose its options',
    async (major, spec) => {
      let { context, root } = await createProject(major)
      await writeFile(
        path.join(root, 'package.json'),
        `${JSON.stringify({ type: 'module' })}\n`,
      )
      await writeFile(
        path.join(root, '.mocharc.js'),
        "export default { spec: 'spec' }\n",
      )

      let session = await mochaAdapter({ command: 'mocha' }).start(context)

      await expect(session.listTestFiles()).resolves.toStrictEqual(
        ['.mocharc.js', spec].map(file => path.join(root, file)),
      )
    },
  )

  it.each([
    ['mocha', true],
    ['_mocha', false],
  ])(
    "puts the node-option values of the options on Node's command line under %s: %s",
    async (binary, moved) => {
      let { context } = await createProject(12)

      await mochaAdapter({
        command: `${binary} --config rc/node-option.json spec`,
      }).start(context)

      expect(existsSync(path.join(context.workDirectory, 'preload.cjs'))).toBe(
        moved,
      )
    },
  )

  describe.each([
    [10, ['setup.js', 'test/a.test.js']],
    [11, ['setup.js', 'test/a.test.js']],
    [12, ['.mocharc.mjs', 'hook.js', 'setup.js', 'spec/b.spec.js']],
  ] as const)('on Mocha %i', (major, files) => {
    it('reads the rc file of the root and MOCHA_OPTIONS as that Mocha does', async () => {
      let { context, root } = await createProject(major)
      await cp(
        path.join(root, 'rc', '.mocharc.mjs'),
        path.join(root, '.mocharc.mjs'),
      )
      vi.stubEnv('MOCHA_OPTIONS', '--file setup.js spec')

      let session = await mochaAdapter({ command: 'mocha' }).start(context)

      expect(session.version).toBe(await readMochaVersion(root))
      await expect(session.listTestFiles()).resolves.toStrictEqual(
        files.map(file => path.join(root, file)),
      )
    })

    it('reads --spec of MOCHA_OPTIONS', async () => {
      let { context, root } = await createProject(major)
      vi.stubEnv('MOCHA_OPTIONS', '--spec spec')

      let session = await mochaAdapter({ command: 'mocha' }).start(context)

      await expect(session.listTestFiles()).resolves.toStrictEqual([
        path.join(root, 'spec', 'b.spec.js'),
      ])
    })

    it('never mutates the files of a ui and a reporter given as bare paths, which that Mocha requires from the root', async () => {
      let { context, root } = await createProject(major)
      await mkdir(path.join(root, 'reporters'))
      await mkdir(path.join(root, 'src'))
      await writeFile(path.join(root, 'reporters', 'custom.js'), '')
      await writeFile(path.join(root, 'src', 'ui.cjs'), '')
      await writeFile(
        path.join(root, '.mocharc.cjs'),
        "module.exports = { reporter: 'reporters/custom.js', ui: 'src/ui.cjs', spec: 'spec' }\n",
      )

      let session = await mochaAdapter({ command: 'mocha' }).start(context)

      await expect(session.listTestFiles()).resolves.toStrictEqual(
        [
          '.mocharc.cjs',
          'reporters/custom.js',
          'spec/b.spec.js',
          'src/ui.cjs',
        ].map(file => path.join(root, file)),
      )
    })

    it.each([
      ["NODE_OPTIONS='--require ./bootstrap.cjs' mocha", 'bootstrap.cjs'],
      [
        'node -r ./bootstrap.cjs node_modules/mocha/bin/mocha.js',
        'bootstrap.cjs',
      ],
      ["NODE_OPTIONS='--import ./bootstrap.mjs' mocha", 'bootstrap.mjs'],
    ])(
      'reads the rc file after the module that %s loads first, as that Mocha does, and never mutates that module',
      async (command, bootstrap) => {
        let { context, root } = await createProject(major)
        await writeFile(
          path.join(root, '.mocharc.cjs'),
          "module.exports = { spec: process.env.SUITE ?? 'test' }\n",
        )
        await writeFile(
          path.join(root, 'bootstrap.cjs'),
          "process.env.SUITE = 'spec'\n",
        )
        await writeFile(
          path.join(root, 'bootstrap.mjs'),
          "process.env.SUITE = 'spec'\n",
        )

        let session = await mochaAdapter({ command }).start(context)

        await expect(session.listTestFiles()).resolves.toStrictEqual(
          ['.mocharc.cjs', bootstrap, 'spec/b.spec.js'].map(file =>
            path.join(root, file),
          ),
        )
      },
    )
  })
})
