import {
  writeFile,
  realpath,
  readFile,
  symlink,
  mkdtemp,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { type ChildProcess, spawn } from 'node:child_process'
import { availableParallelism, tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { MochaAdapterOptions } from '../../../adapters/mocha/types/mocha-adapter-options'
import type { MochaInspectRecord } from '../../../adapters/mocha/types/mocha-inspect-record'
import type { MochaHandle } from '../../../adapters/mocha/types/mocha-handle'
import type { AdapterSession } from '../../../types/adapter/adapter-session'
import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { Diagnostic } from '../../../types/mutant/diagnostic'

import { getMochaCacheInputs } from '../../../adapters/mocha/get-mocha-cache-inputs'
import { listMochaTestFiles } from '../../../adapters/mocha/list-mocha-test-files'
import { readPreforkSwitch } from '../../../adapters/shared/read-prefork-switch'
import { startMochaSession } from '../../../adapters/mocha/start-mocha-session'
import { stopProcessGroup } from '../../../adapters/shared/stop-process-group'
import { readNodeRuntime } from '../../../adapters/shared/read-node-runtime'
import { getPreloadPath } from '../../../adapters/mocha/get-preload-path'
import { getSpareLimit } from '../../../adapters/shared/get-spare-limit'
import { createMochaProject } from '../../helpers/create-mocha-project'
import { inspectMocha } from '../../../adapters/mocha/inspect-mocha'

/* Cspell:words bunfig mocharc */

vi.mock(import('../../../adapters/shared/read-node-runtime'), () => ({
  readNodeRuntime: vi.fn(),
}))

vi.mock(import('../../../adapters/shared/read-prefork-switch'), () => ({
  readPreforkSwitch: vi.fn(() => true),
}))

vi.mock(import('../../../adapters/shared/get-spare-limit'), () => ({
  getSpareLimit: vi.fn(() => 2),
}))

vi.mock(import('../../../adapters/mocha/inspect-mocha'), () => ({
  inspectMocha: vi.fn(),
}))

vi.mock(import('../../../adapters/mocha/get-mocha-cache-inputs'), () => ({
  getMochaCacheInputs: vi.fn(() => ({ settings: null, files: [] })),
}))

vi.mock(
  import('../../../adapters/mocha/list-mocha-test-files'),
  async importOriginal => {
    let actual = await importOriginal()
    return { listMochaTestFiles: vi.fn(actual.listMochaTestFiles) }
  },
)

/**
 * Directories of the current test, removed after it.
 */
let directories: string[] = []

/**
 * Processes the current test started with `startSleeper`.
 */
let sleepers: ChildProcess[] = []

/**
 * Copies the config fixture with Mocha 12 and makes a work directory reached
 * through a link.
 *
 * @param scripts - Scripts of the copy's `package.json`, when not the
 *   fixture's.
 * @returns Context of a session in the copy, its root, and the real path of the
 *   work directory.
 */
async function createProject(scripts?: Record<string, string>): Promise<{
  context: AdapterContext
  work: string
  root: string
}> {
  let root = await createMochaProject('config', 12)
  let work = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-work-')))
  let link = `${work}-link`
  directories.push(root, work, link)
  await symlink(work, link)
  if (scripts !== undefined) {
    await writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ scripts }),
    )
  }
  return {
    context: { workDirectory: link, concurrency: 2, files: [], root },
    work,
    root,
  }
}

/**
 * Starts a Node process that sleeps as the leader of a process group.
 *
 * @returns The process and a promise of the signal that ends it.
 */
function startSleeper(): {
  ended: Promise<NodeJS.Signals | null>
  child: ChildProcess
} {
  let child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], {
    stdio: 'ignore',
    detached: true,
  })
  sleepers.push(child)
  let ended = new Promise<NodeJS.Signals | null>(resolve => {
    child.on('exit', (_code, signal) => {
      resolve(signal)
    })
  })
  return { child, ended }
}

/**
 * Makes the record of an inspect that found the setup file and the spec file of
 * the copy.
 *
 * @param root - Root of the copy, where the paths of the record start.
 * @param fields - What differs from that record.
 * @returns What the mocked inspect resolves with.
 */
function createRecord(
  root: string,
  fields: Partial<MochaInspectRecord> = {},
): MochaInspectRecord {
  return {
    files: [path.join(root, 'spec', 'b.spec.js')],
    options: { file: ['setup.js'], _: ['spec'] },
    setup: [path.join(root, 'setup.js')],
    kind: 'inspect',
    timeouts: true,
    config: null,
    plugins: [],
    child: null,
    node: [],
    ...fields,
  }
}

/**
 * Reads the live session a session lists its test files with.
 *
 * @param session - Session whose inspect is mocked.
 * @returns The handle of the session.
 */
async function readHandle(session: AdapterSession): Promise<MochaHandle> {
  await session.listTestFiles()
  let [handle] = vi.mocked(listMochaTestFiles).mock.calls.at(-1)!
  return handle as MochaHandle
}

describe('startMochaSession', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_OPTIONS', undefined)
    vi.mocked(readNodeRuntime).mockResolvedValue({
      version: 'v26.14.0',
      typescript: true,
      compiles: true,
    })
  })

  afterEach(async () => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    vi.mocked(readNodeRuntime).mockReset()
    vi.mocked(inspectMocha).mockReset()
    vi.mocked(getMochaCacheInputs).mockClear()
    vi.mocked(listMochaTestFiles).mockClear()
    vi.mocked(getSpareLimit).mockClear()
    for (let child of sleepers.splice(0)) {
      stopProcessGroup(child.pid!)
    }
    await Promise.all(
      directories.map(directory =>
        rm(directory, { recursive: true, force: true }),
      ),
    )
    directories = []
  })

  it("starts a session from the test script, with the variables of mootant's process, the script and the options in that order, and none named MOOTANT_*", async () => {
    let { context, root, work } = await createProject({
      test: 'SCRIPT=script OPTIONS=script mocha --file setup.js spec',
    })
    vi.stubEnv('PROCESS', 'process')
    vi.stubEnv('SCRIPT', 'process')
    vi.stubEnv('OPTIONS', 'process')
    vi.stubEnv('MOOTANT_UNIT', '{}')
    let record = createRecord(root)
    vi.mocked(inspectMocha).mockResolvedValue(record)
    let manifest = JSON.parse(
      await readFile(
        path.join(root, 'node_modules', 'mocha', 'package.json'),
        'utf8',
      ),
    ) as { version: string }

    let session = await startMochaSession(context, {
      env: { OPTIONS: 'options' },
    })

    expect(session).toMatchObject({
      version: manifest.version,
      diagnostics: [],
      workers: 2,
    })
    await expect(session.listTestFiles()).resolves.toStrictEqual([
      path.join(root, 'setup.js'),
      path.join(root, 'spec', 'b.spec.js'),
    ])

    let handle = await readHandle(session)
    let reporter = path.join(work, 'mocha', 'reporter.cjs')

    expect(handle.env).toMatchObject({
      PROCESS: 'process',
      OPTIONS: 'options',
      SCRIPT: 'script',
    })
    expect(
      Object.keys(handle.env).filter(name => name.startsWith('MOOTANT_')),
    ).toStrictEqual([])
    expect(vi.mocked(inspectMocha).mock.calls[0]![0]).toMatchObject({
      preload: getPreloadPath(),
      groups: handle.groups,
      env: handle.env,
      context,
    })
    expect(handle.args).toStrictEqual([
      '--import',
      pathToFileURL(getPreloadPath()).href,
      path.join(
        await realpath(path.join(root, 'node_modules', 'mocha')),
        'lib',
        'cli',
        'cli.js',
      ),
      '--file',
      'setup.js',
      'spec',
      '--no-parallel',
      '--no-bail',
      '--reporter',
      reporter,
    ])
    expect(handle).toMatchObject({
      state: {
        teardownErrors: new Map(),
        instrumented: new Map(),
        modules: new Map(),
        plan: null,
        count: 0,
      },
      preload: getPreloadPath(),
      node: process.execPath,
      inspect: record,
      commonjs: false,
      tsx: false,
      pipe: true,
      workers: 2,
      spares: 2,
      reporter,
      context,
    })
    expect(getSpareLimit).toHaveBeenCalledWith(2)

    let Reporter = class {}
    let key = Symbol.for('mootant.mocha')
    Reflect.set(globalThis, key, { Reporter })
    try {
      expect(createRequire(import.meta.url)(reporter)).toBe(Reporter)
    } finally {
      Reflect.deleteProperty(globalThis, key)
    }

    await expect(
      session.dryRun({
        timeouts: { file: 1, test: 1 },
        instrumented: true,
        repeat: false,
        related: [],
        files: [],
      }),
    ).resolves.toStrictEqual({
      mismatched: [],
      unserved: [],
      outside: [],
      served: [],
      files: [],
      tests: [],
      hung: [],
    })
    expect(handle.state.plan).toBe(
      path.join(context.workDirectory, 'switched', 'plan.json'),
    )
    await expect(session.runIsolated({ units: [] })).resolves.toStrictEqual({
      units: [],
    })
    await expect(session.runBatch({ units: [] })).rejects.toThrow(
      new Error('The mocha adapter has no batch mode.'),
    )
    await expect(session.close()).resolves.toStrictEqual([])
  })

  it('builds the cache inputs when the core asks for them, with Babel among them once a unit of the dry runs loaded @babel/register, and tsx once the units load it', async () => {
    let { context, root } = await createProject({
      test: 'SCRIPT=script mocha --config .mocharc.cjs spec',
    })
    vi.stubEnv('OPTIONS', 'process')
    vi.stubEnv('MOOTANT_UNIT', '{}')
    let record = createRecord(root, { node: ['--enable-source-maps'] })
    vi.mocked(inspectMocha).mockResolvedValue(record)
    let manifest = JSON.parse(
      await readFile(
        path.join(root, 'node_modules', 'mocha', 'package.json'),
        'utf8',
      ),
    ) as { version: string }
    let session = await startMochaSession(context, {
      env: { OPTIONS: 'options' },
    })
    let handle = await readHandle(session)
    let plain = await session.cacheInputs!()
    handle.state.modules.set(path.join(root, 'spec', 'a.spec.js'), new Set())
    handle.state.modules.set(
      path.join(root, 'spec', 'b.spec.js'),
      new Set([path.join(root, 'node_modules/@babel/register/lib/index.js')]),
    )
    await session.cacheInputs!()
    handle.tsx = true
    await session.cacheInputs!()
    let [[first], [second], [third]] = vi.mocked(getMochaCacheInputs).mock
      .calls as [
      [Parameters<typeof getMochaCacheInputs>[0]],
      [Parameters<typeof getMochaCacheInputs>[0]],
      [Parameters<typeof getMochaCacheInputs>[0]],
    ]
    let { env, ...rest } = first

    expect(plain).toStrictEqual({ settings: null, files: [] })
    expect(rest).toStrictEqual({
      shellFiles: [
        'pnpm-workspace.yaml',
        'package.json',
        'bunfig.toml',
        '.npmrc',
        '.yarnrc',
      ].map(name => path.join(root, name)),
      set: { OPTIONS: 'options', SCRIPT: 'script' },
      args: ['--config', '.mocharc.cjs', 'spec'],
      nodeFlags: ['--enable-source-maps'],
      mocha: manifest.version,
      version: 'v26.14.0',
      inspect: record,
      babel: false,
      tsx: false,
      root,
    })
    expect(env).toMatchObject({ OPTIONS: 'options', SCRIPT: 'script' })
    expect(Object.hasOwn(env, 'MOOTANT_UNIT')).toBe(false)
    expect(second).toStrictEqual({ ...first, babel: true })
    expect(third).toStrictEqual({ ...second, tsx: true })
  })

  it('runs as many test files at once as the cores but one without a concurrency, and CommonJS through its own loader where Node skips _compile', async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(createRecord(root))
    vi.mocked(readNodeRuntime).mockResolvedValue({
      version: 'v22.12.0',
      typescript: false,
      compiles: false,
    })

    let session = await startMochaSession({ ...context, concurrency: null }, {})

    expect(session.workers).toBe(Math.max(1, availableParallelism() - 1))
    await expect(readHandle(session)).resolves.toMatchObject({
      workers: session.workers,
      commonjs: true,
    })
  })

  it('starts no spare process when switched off, on Windows, or with a legacy loader among the Node flags of the options', async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(createRecord(root))
    vi.mocked(readPreforkSwitch).mockReturnValueOnce(false)

    await expect(
      readHandle(await startMochaSession(context, {})),
    ).resolves.toMatchObject({ pipe: true, spares: 0 })

    let platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'win32' })
    try {
      await expect(
        readHandle(await startMochaSession(context, {})),
      ).resolves.toMatchObject({ pipe: false, spares: 0 })
    } finally {
      Object.defineProperty(process, 'platform', platform)
    }

    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, { node: ['--experimental-loader=./loader.mjs'] }),
    )
    let handle = await readHandle(await startMochaSession(context, {}))

    expect(handle).toMatchObject({ pipe: true, spares: 0 })
    expect(handle.args.slice(0, 3)).toStrictEqual([
      '--require',
      path.join(context.workDirectory, 'preload.cjs'),
      '--experimental-loader=./loader.mjs',
    ])
    expect(existsSync(path.join(context.workDirectory, 'preload.cjs'))).toBe(
      true,
    )
  })

  it("lists the modules that NODE_OPTIONS, the command's Node flags and those of Mocha's options load by path among the files it never mutates", async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, { node: ['--require=./hook.js'] }),
    )

    let session = await startMochaSession(context, {
      command: 'node --import ./loader.mjs node_modules/.bin/mocha spec',
      env: { NODE_OPTIONS: '--require ./rc/env.cjs' },
    })

    await expect(session.listTestFiles()).resolves.toStrictEqual(
      ['hook.js', 'loader.mjs', 'rc/env.cjs', 'setup.js', 'spec/b.spec.js'].map(
        file => path.join(root, file),
      ),
    )
  })

  it("gives the units the variables the rc file set or removed, none named MOOTANT_*, and the child's Mocha arguments when bin/mocha.js would spawn a child, and reads NODE_OPTIONS and builds the cache inputs with those variables", async () => {
    let { context, root, work } = await createProject()
    vi.stubEnv('GONE', 'process')
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, {
        child: {
          env: {
            NODE_OPTIONS: '--require ./hook.js',
            SUITE: 'spawned',
            MOOTANT_X: '1',
            GONE: null,
          },
          args: ['spec', '--no-config', '--no-package', '--grep', 'base'],
        },
        node: ['--expose-gc'],
      }),
    )

    let session = await startMochaSession(context, {})
    let handle = await readHandle(session)
    await session.cacheInputs!()
    let [[inputs]] = vi.mocked(getMochaCacheInputs).mock.calls as [
      [Parameters<typeof getMochaCacheInputs>[0]],
    ]

    expect(handle.args).toStrictEqual([
      '--expose-gc',
      path.join(
        await realpath(path.join(root, 'node_modules', 'mocha')),
        'lib',
        'cli',
        'cli.js',
      ),
      'spec',
      '--no-config',
      '--no-package',
      '--grep',
      'base',
      '--no-parallel',
      '--no-bail',
      '--reporter',
      path.join(work, 'mocha', 'reporter.cjs'),
    ])
    expect(handle.env).toMatchObject({
      NODE_OPTIONS: `--require=${JSON.stringify(getPreloadPath())} --require ./hook.js`,
      SUITE: 'spawned',
    })
    expect(inputs.env).toMatchObject({
      NODE_OPTIONS: '--require ./hook.js',
      SUITE: 'spawned',
    })
    expect(
      [handle.env, inputs.env].map(environment =>
        Object.keys(environment).filter(
          name => name === 'GONE' || name === 'MOOTANT_X',
        ),
      ),
    ).toStrictEqual([[], []])
    await expect(session.listTestFiles()).resolves.toStrictEqual(
      ['hook.js', 'setup.js', 'spec/b.spec.js'].map(file =>
        path.join(root, file),
      ),
    )
  })

  it.each<{
    fields: Partial<MochaInspectRecord>
    options: MochaAdapterOptions
    flags: string[]
    form: string
  }>([
    {
      fields: {
        child: { args: ['spec', '--no-config', '--no-package'], env: {} },
        node: ['--env-file=units.env'],
      },
      form: "the Node flags of Mocha's options name when bin/mocha.js would spawn a child",
      flags: ['--env-file=units.env'],
      options: {},
    },
    {
      options: {
        command: 'node --env-file units.env node_modules/.bin/mocha spec',
      },
      form: 'the Node flags of the command name without a spawn',
      flags: ['--env-file', 'units.env'],
      fields: {},
    },
  ])(
    'gives the units the NODE_OPTIONS of the env file that $form, as Node takes it from there, with the preload required first, and reads it for the files it never mutates and the cache inputs',
    async ({ options, fields, flags }) => {
      let { context, root } = await createProject()
      await writeFile(
        path.join(root, 'units.env'),
        'NODE_OPTIONS=--require ./hook.cjs\nKEPT=file\n',
      )
      await writeFile(path.join(root, 'hook.cjs'), '')
      vi.mocked(inspectMocha).mockResolvedValue(createRecord(root, fields))

      let session = await startMochaSession(context, options)
      let handle = await readHandle(session)
      await session.cacheInputs!()
      let [[inputs]] = vi.mocked(getMochaCacheInputs).mock.calls as [
        [Parameters<typeof getMochaCacheInputs>[0]],
      ]

      expect(handle.env['NODE_OPTIONS']).toBe(
        `--require=${JSON.stringify(getPreloadPath())} --require ./hook.cjs`,
      )
      expect(handle.env['KEPT']).toBeUndefined()
      expect(handle.args.slice(0, flags.length + 1)).toStrictEqual([
        ...flags,
        path.join(
          await realpath(path.join(root, 'node_modules', 'mocha')),
          'lib',
          'cli',
          'cli.js',
        ),
      ])
      expect(inputs.env['NODE_OPTIONS']).toBe('--require ./hook.cjs')
      await expect(session.listTestFiles()).resolves.toStrictEqual(
        ['hook.cjs', 'setup.js', 'spec/b.spec.js'].map(file =>
          path.join(root, file),
        ),
      )
    },
  )

  it.each([
    ['', ''],
    [
      '--require ./own.cjs',
      `--require=${JSON.stringify(getPreloadPath())} --require ./own.cjs`,
    ],
  ])(
    "keeps the units' NODE_OPTIONS '%s' of the environment over that of an env file, as Node does",
    async (nodeOptions, placed) => {
      let { context, root } = await createProject()
      await writeFile(
        path.join(root, 'units.env'),
        'NODE_OPTIONS=--require ./hook.cjs\n',
      )
      vi.stubEnv('NODE_OPTIONS', nodeOptions)
      vi.mocked(inspectMocha).mockResolvedValue(
        createRecord(root, { node: ['--env-file=units.env'] }),
      )

      let handle = await readHandle(await startMochaSession(context, {}))

      expect(handle.env['NODE_OPTIONS']).toBe(placed)
    },
  )

  it("leaves the Node flags of the command out of the units and out of the cache's Node flags when bin/mocha.js would spawn a child, as that child gets none, and still never mutates the modules they load", async () => {
    let { context, root, work } = await createProject()
    await writeFile(path.join(root, 'own.cjs'), '')
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, {
        child: { args: ['spec', '--no-config', '--no-package'], env: {} },
        node: ['--expose-gc'],
      }),
    )

    let session = await startMochaSession(context, {
      command: 'node -r ./own.cjs node_modules/.bin/mocha --expose-gc',
    })
    let handle = await readHandle(session)
    await session.cacheInputs!()
    let [[inputs]] = vi.mocked(getMochaCacheInputs).mock.calls as [
      [Parameters<typeof getMochaCacheInputs>[0]],
    ]

    expect(handle.args).toStrictEqual([
      '--import',
      pathToFileURL(getPreloadPath()).href,
      '--expose-gc',
      path.join(
        await realpath(path.join(root, 'node_modules', 'mocha')),
        'lib',
        'cli',
        'cli.js',
      ),
      'spec',
      '--no-config',
      '--no-package',
      '--no-parallel',
      '--no-bail',
      '--reporter',
      path.join(work, 'mocha', 'reporter.cjs'),
    ])
    expect(inputs.nodeFlags).toStrictEqual(['--expose-gc'])
    await expect(session.listTestFiles()).resolves.toStrictEqual(
      ['own.cjs', 'setup.js', 'spec/b.spec.js'].map(file =>
        path.join(root, file),
      ),
    )
  })

  it('starts with tsx that only the Node flags of the command load when bin/mocha.js would spawn a child, which loads no tsx, where Node compiles CommonJS modules past _compile', async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, {
        child: { args: ['spec', '--no-config', '--no-package'], env: {} },
        node: ['--expose-gc'],
      }),
    )
    vi.mocked(readNodeRuntime).mockResolvedValue({
      version: 'v24.11.0',
      typescript: true,
      compiles: false,
    })

    let session = await startMochaSession(context, {
      command: 'node --import tsx node_modules/.bin/mocha --expose-gc',
    })

    await expect(readHandle(session)).resolves.toMatchObject({ tsx: false })
  })

  it("turns Mocha's timeouts off in the units when the inspect found them off", async () => {
    let { context, root, work } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, { timeouts: false }),
    )

    let handle = await readHandle(await startMochaSession(context, {}))

    expect(handle.args.slice(-2)).toStrictEqual([
      path.join(work, 'mocha', 'reporter.cjs'),
      '--timeout=0',
    ])
  })

  it('refuses the options it cannot run with', async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, { options: { watch: true, _: [] } }),
    )

    await expect(startMochaSession(context, {})).rejects.toThrow(
      new Error(
        'mootant runs each test file once; remove --watch from the Mocha command.',
      ),
    )
  })

  it.each<[string, MochaAdapterOptions, Partial<MochaInspectRecord>]>([
    [
      'the Node flags of the command',
      { command: 'node --import tsx node_modules/.bin/mocha spec' },
      {},
    ],
    ['NODE_OPTIONS', { env: { NODE_OPTIONS: '--import=tsx' } }, {}],
    [
      "the Node flags of Mocha's options",
      {},
      { node: ['--experimental-loader=tsx'] },
    ],
    ["Mocha's --require", {}, { options: { require: ['tsx'], _: ['spec'] } }],
  ])(
    'refuses tsx from %s where Node compiles CommonJS modules past _compile',
    async (_, options, fields) => {
      let { context, root } = await createProject()
      vi.mocked(inspectMocha).mockResolvedValue(createRecord(root, fields))
      vi.mocked(readNodeRuntime).mockResolvedValue({
        version: 'v24.11.0',
        typescript: true,
        compiles: false,
      })

      await expect(startMochaSession(context, options)).rejects.toThrow(
        new Error(
          "tsx cannot load modules beside mootant's module hooks on Node v24.11.0; use Node 22.22.3, 24.11.1 or a later version, with tsx 4.23.1 or later.",
        ),
      )
    },
  )

  it.each<[string, string, boolean]>([
    ['tsx/cjs', 'v24.11.0', false],
    ['tsx', 'v24.11.1', true],
  ])(
    'starts with %s from every source of loaders on Node %s, knowing that the test processes load tsx',
    async (loader, version, compiles) => {
      let { context, root } = await createProject()
      vi.mocked(inspectMocha).mockResolvedValue(
        createRecord(root, {
          options: { require: [loader], _: ['spec'] },
          node: [`--import=${loader}`],
        }),
      )
      vi.mocked(readNodeRuntime).mockResolvedValue({
        typescript: true,
        compiles,
        version,
      })

      let session = await startMochaSession(context, {
        command: `node --require ${loader} node_modules/.bin/mocha spec`,
        env: { NODE_OPTIONS: `-r ${loader}` },
      })

      expect(session.diagnostics).toStrictEqual([])
      await expect(readHandle(session)).resolves.toMatchObject({ tsx: true })
    },
  )

  it("puts the warnings of the options after those of the command and before those of Node's command line", async () => {
    let { context, root } = await createProject({
      test: 'mocha $FLAGS spec',
    })
    vi.mocked(inspectMocha).mockResolvedValue(
      createRecord(root, {
        options: { parallel: true, _: ['spec'] },
        node: ['--inspect'],
      }),
    )

    let session = await startMochaSession(context, {})

    expect(session.diagnostics!.map(({ message }) => message)).toStrictEqual([
      'mootant ignores $FLAGS of the test command.',
      'mootant runs each test file in a process of its own, so --parallel of the Mocha options is overridden.',
      'mootant ignores --inspect of the Mocha options.',
    ])
  })

  it('stops the groups of its own test processes when it closes, twice too, and leaves other processes', async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(createRecord(root))
    let own = startSleeper()
    let other = startSleeper()
    let session = await startMochaSession(context, {})
    let handle = await readHandle(session)
    handle.groups.add(own.child.pid!)
    await session.close()

    await expect(own.ended).resolves.toBe('SIGKILL')
    expect(handle.groups.size).toBe(0)
    await expect(session.close()).resolves.toStrictEqual([])
    expect(() => process.kill(other.child.pid!, 0)).not.toThrow()
  })

  it('gives an error for each global teardown that failed in a dry run when it closes, twice too', async () => {
    let { context, root } = await createProject()
    vi.mocked(inspectMocha).mockResolvedValue(createRecord(root))
    let session = await startMochaSession(context, {})
    let handle = await readHandle(session)
    let error: Diagnostic = {
      message:
        "Mocha's global teardown failed in the run of spec/b.spec.js: Error: closed",
      code: 'teardown-failed',
      severity: 'error',
      column: null,
      file: null,
      line: null,
    }
    handle.state.teardownErrors.set('Error: closed', error)

    await expect(session.close()).resolves.toStrictEqual([error])
    await expect(session.close()).resolves.toStrictEqual([error])
  })

  it('stops the inspect once the run is interrupted', async () => {
    let { context } = await createProject()
    let controller = new AbortController()
    let inspect = startSleeper()
    vi.mocked(inspectMocha).mockImplementationOnce(async input => {
      input.groups.add(inspect.child.pid!)
      controller.abort()
      await inspect.ended
      throw new Error('Mocha was stopped by SIGKILL.')
    })

    await expect(
      startMochaSession({ ...context, signal: controller.signal }, {}),
    ).rejects.toThrow(new Error('Mocha was stopped by SIGKILL.'))
    await expect(inspect.ended).resolves.toBe('SIGKILL')
  })

  it('stops the groups of its own test processes once the run is interrupted', async () => {
    let { context, root } = await createProject()
    let controller = new AbortController()
    vi.mocked(inspectMocha).mockResolvedValue(createRecord(root))
    let own = startSleeper()
    let other = startSleeper()
    let handle = await readHandle(
      await startMochaSession({ ...context, signal: controller.signal }, {}),
    )
    handle.groups.add(own.child.pid!)
    controller.abort()

    await expect(own.ended).resolves.toBe('SIGKILL')
    expect(() => process.kill(other.child.pid!, 0)).not.toThrow()
  })
})
