import {
  writeFile,
  readFile,
  realpath,
  mkdtemp,
  mkdir,
  rm,
} from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRequire, Module } from 'node:module'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaInspectRecord } from '../../../../adapters/mocha/types/mocha-inspect-record'
import type { MochaInspectUnit } from '../../../../adapters/mocha/types/mocha-inspect-unit'
import type { InputTracking } from '../../../../adapters/shared/types/input-tracking'
import type { MochaReporter } from '../../../../adapters/mocha/types/mocha-reporter'
import type { MochaClass } from '../../../../adapters/mocha/types/mocha-class'
import type { MutantRuntime } from '../../../../types/adapter/mutant-runtime'
import type { MochaUnit } from '../../../../adapters/mocha/types/mocha-unit'

import { installModuleHooks } from '../../../../adapters/shared/preload/install-module-hooks'
import { enableCompileCache } from '../../../../adapters/shared/enable-compile-cache'
import { inspectOptions } from '../../../../adapters/mocha/preload/inspect-options'
import { skipCliReads } from '../../../../adapters/mocha/preload/skip-cli-reads'
import { trackInputs } from '../../../../adapters/shared/track-inputs'

/* Cspell:words unparse */

vi.mock(import('node:test'), () => {
  throw new Error('The preload imported node:test.')
})

vi.mock(import('node:worker_threads'), () => ({ isMainThread: true }) as never)

vi.mock(import('../../../../adapters/mocha/preload/inspect-options'), () => ({
  inspectOptions: vi.fn<typeof inspectOptions>(),
}))

vi.mock(
  import('../../../../adapters/shared/preload/install-module-hooks'),
  () => ({ installModuleHooks: vi.fn(() => 'sync' as const) }),
)

vi.mock(import('../../../../adapters/shared/enable-compile-cache'), () => ({
  enableCompileCache: vi.fn<typeof enableCompileCache>(),
}))

vi.mock(import('../../../../adapters/shared/track-inputs'), () => ({
  trackInputs: vi.fn(() => ({
    follow: () => ({ environment: ['A'], modified: [], files: [] }),
    stop: () => ({ environment: ['A'], modified: [], files: [] }),
    skipped: new Set<string>(),
    files: new Set<string>(),
    real: {},
  })),
}))

vi.mock(import('../../../../adapters/mocha/preload/skip-cli-reads'), () => ({
  skipCliReads: vi.fn<typeof skipCliReads>(),
}))

/**
 * A fake of Mocha's class as `lib/mocha` exports it, with the four methods
 * mootant wraps, its own `loadFilesAsync` kept on the class, and the base of
 * its reporters.
 */
const FAKE_MOCHA = `
let { EventEmitter } = require('node:events')

class Mocha {
  constructor(files) {
    this.suite = new EventEmitter()
    this.files = files
  }

  loadFiles() {}

  async loadFilesAsync() {
    for (let file of this.files) {
      this.suite.emit('pre-require', globalThis, file, this)
      this.suite.emit('post-require', globalThis, file, this)
    }
  }

  async runGlobalSetup() {}

  async runGlobalTeardown() {}
}

class Base {
  constructor(runner) {
    this.failures = []
    this.runner = runner
  }

  static list() {}
}

Mocha.loadFilesAsync = Mocha.prototype.loadFilesAsync
Mocha.reporters = { Base }
module.exports = Mocha
`

/**
 * Node's `require`, through which the preload loads Mocha.
 */
let require = createRequire(import.meta.url)

/**
 * Arguments of the test process, which a test replaces.
 */
let { argv } = process

/**
 * Temporary directory of the current test.
 */
let directory = ''

/**
 * Makes a unit of a fake Mocha project in a new temporary directory and passes
 * it to the preload, with Mocha's command line as the main script.
 *
 * @param fields - Mode, mutant and hit limit of the unit.
 * @returns What the preload reads from `MOOTANT_UNIT`.
 */
async function createUnit(
  fields: Pick<MochaUnit, 'hitLimit' | 'mutant' | 'mode'>,
): Promise<MochaUnit> {
  let out = await createOut()
  let mocha = path.join(directory, 'mocha/lib/mocha.js')
  let cli = path.join(directory, 'mocha/lib/cli/cli.js')
  await mkdir(path.dirname(cli), { recursive: true })
  await writeFile(mocha, FAKE_MOCHA)
  await writeFile(cli, '')
  await writeFile(path.join(directory, 'plan.json'), '{}')
  let unit: MochaUnit = {
    ...fields,
    setup: [path.join(directory, 'test/setup.js')],
    file: path.join(directory, 'test/b.test.js'),
    directory: path.join(directory, 'work'),
    plan: path.join(directory, 'plan.json'),
    root: directory,
    commonjs: false,
    bail: false,
    mocha,
    out,
  }
  process.env['MOOTANT_UNIT'] = JSON.stringify(unit)
  process.argv = [process.execPath, cli, '--reporter', '/r.cjs']
  vi.stubEnv('BABEL_CACHE_PATH', undefined)
  return unit
}

/**
 * Catches the listeners the preload adds to the process, without adding them.
 *
 * @returns Listeners by event.
 */
function catchListeners(): Map<string, (value: unknown) => void> {
  let handlers = new Map<string, (value: unknown) => void>()
  vi.spyOn(process, 'on').mockImplementation((event, handler) => {
    handlers.set(String(event), handler as (value: unknown) => void)
    return process
  })
  return handlers
}

/**
 * Makes a temporary directory with an empty out file for the current test.
 *
 * @returns Absolute path of the out file.
 */
async function createOut(): Promise<string> {
  directory = await realpath(
    await mkdtemp(path.join(tmpdir(), 'mootant-preload-')),
  )
  let out = path.join(directory, 'out.jsonl')
  await writeFile(out, '')
  return out
}

/**
 * Reads the records of the current test's out file.
 *
 * @param out - Absolute path of the out file.
 * @returns Its records.
 */
async function readRecords(out: string): Promise<object[]> {
  let text = await readFile(out, 'utf8')
  return text
    .split('\n')
    .filter(line => line !== '')
    .map(line => JSON.parse(line) as object)
}

describe('preload', () => {
  afterEach(async () => {
    process.argv = argv
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.resetModules()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    delete process.env['MOOTANT_UNIT']
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.served'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.mocha'))
    Reflect.deleteProperty(Math, Symbol.for('mootant'))
    Reflect.deleteProperty(globalThis, '__mootant')
    await rm(directory, { recursive: true, force: true })
  })

  it('does nothing in a process that is not a unit', async () => {
    let exit = vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
    let on = vi.spyOn(process, 'on')
    await import('../../../../adapters/mocha/preload/preload')

    expect(vi.mocked(inspectOptions)).not.toHaveBeenCalled()
    expect(vi.mocked(installModuleHooks)).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()
    expect(on).not.toHaveBeenCalled()
    expect(Reflect.has(globalThis, Symbol.for('mootant.mocha'))).toBe(false)
  })

  it('writes the record of the inspect and ends the process', async () => {
    let out = await createOut()
    let unit: MochaInspectUnit = {
      modules: {
        collectFiles: '/mocha/lib/cli/collect-files.cjs',
        nodeFlags: '/mocha/lib/cli/node-flags.cjs',
        unparse: '/mocha/lib/cli/unparse-args.js',
        options: '/mocha/lib/cli/options.cjs',
        config: '/mocha/lib/cli/config.cjs',
        mocha: '/mocha/lib/mocha.cjs',
      },
      mode: 'inspect',
      moves: true,
      out,
    }
    let record: MochaInspectRecord = {
      options: { recursive: true, _: [] },
      files: ['/project/test/a.test.js'],
      kind: 'inspect',
      timeouts: true,
      config: null,
      plugins: [],
      child: null,
      setup: [],
      node: [],
    }
    vi.mocked(inspectOptions).mockReturnValue(record)
    process.env['MOOTANT_UNIT'] = JSON.stringify(unit)
    process.argv = [process.execPath, '/w/preload/preload.js', '--recursive']
    let exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('The process exited.')
    })

    await expect(
      import('../../../../adapters/mocha/preload/preload'),
    ).rejects.toThrow('The process exited.')
    expect(vi.mocked(inspectOptions)).toHaveBeenCalledExactlyOnceWith(unit, [
      '--recursive',
    ])
    await expect(readFile(out, 'utf8')).resolves.toBe(
      `${JSON.stringify(record)}\n`,
    )
    expect(exit).toHaveBeenCalledExactlyOnceWith(0)
    expect(process.env['MOOTANT_UNIT']).toBeUndefined()
    expect(vi.mocked(installModuleHooks)).not.toHaveBeenCalled()
  })

  it('starts a dry unit with Mocha patched before inputs are tracked, and writes its records with their time', async () => {
    let unit = await createUnit({ hitLimit: null, mutant: 'm', mode: 'dry' })
    let order: boolean[] = []
    let tracking = vi.mocked(trackInputs).getMockImplementation()!
    vi.mocked(trackInputs).mockImplementationOnce((...parameters) => {
      let cached = Object.hasOwn(require.cache, unit.mocha)
      let mocha = require(unit.mocha) as {
        prototype: { loadFilesAsync: unknown }
        loadFilesAsync: unknown
      }
      order.push(
        cached,
        mocha.prototype.loadFilesAsync !== mocha.loadFilesAsync,
      )
      return tracking(...parameters)
    })
    let handlers = catchListeners()
    await import('../../../../adapters/mocha/preload/preload')

    expect(process.env['MOOTANT_UNIT']).toBeUndefined()
    expect(vi.mocked(enableCompileCache)).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ register: expect.any(Function) as unknown }),
      unit.directory,
    )
    expect(vi.mocked(installModuleHooks).mock.calls[0]![1].data).toStrictEqual({
      plan: unit.plan,
      main: undefined,
      out: unit.out,
    })
    expect(process.env['BABEL_CACHE_PATH']).toBe(
      path.join(directory, 'babel.json'),
    )
    expect(vi.mocked(trackInputs)).toHaveBeenCalledExactlyOnceWith(
      { directory: unit.directory, root: directory },
      {
        ignored: [
          'MOCHA_OPTIONS',
          'MOCHA_COLORS',
          'FORCE_COLOR',
          'BABEL_CACHE_PATH',
        ],
      },
    )
    expect(vi.mocked(skipCliReads)).toHaveBeenCalledExactlyOnceWith({
      skipped: (vi.mocked(trackInputs).mock.results[0]!.value as InputTracking)
        .skipped,
      prototype: Module.prototype,
      mocha: unit.mocha,
    })
    expect(order).toStrictEqual([true, true])
    expect([...handlers.keys()]).toStrictEqual([
      'uncaughtExceptionMonitor',
      'exit',
    ])
    expect(Reflect.has(globalThis, Symbol.for('mootant.loaded'))).toBe(false)

    let runtime = Reflect.get(globalThis, '__mootant') as MutantRuntime

    expect(runtime).toMatchObject({
      coverage: new Set(),
      hitLimit: Infinity,
      active: 'm',
    })

    let Mocha = require(unit.mocha) as new (files: string[]) => {
      loadFilesAsync(): Promise<void>
    }
    let mocha = new Mocha([
      unit.setup[0]!,
      path.join(directory, 'test/a.test.js'),
      unit.file!,
    ])
    await mocha.loadFilesAsync()
    let global = globalThis as Record<
      symbol,
      ((file: string) => void) | undefined
    >
    global[Symbol.for('mootant.served')]?.('/a.js')
    runtime.hit('a')
    runtime.hit('m')
    handlers.get('uncaughtExceptionMonitor')!(new Error('thrown'))
    handlers.get('exit')!(0)
    let records = await readRecords(unit.out)
    let time = expect.any(Number) as unknown

    expect(records[0]).toMatchObject({ kind: 'start', hooks: 'sync' })
    expect(records.slice(1)).toStrictEqual([
      { file: unit.setup[0], kind: 'spec', time },
      { file: unit.file, kind: 'spec', time },
      { kind: 'served', file: '/a.js' },
      { kind: 'reached', hits: 2, time },
      {
        message: 'thrown',
        kind: 'uncaught',
        reached: true,
        state: 'none',
        time,
      },
      {
        required: expect.arrayContaining([unit.mocha]) as unknown,
        covers: ['a', 'm'],
        environment: ['A'],
        reached: true,
        modified: [],
        kind: 'end',
        via: 'exit',
        files: [],
        total: 2,
        hits: 2,
        time,
      },
    ])
  })

  it('counts the sites of a test that the process exits in with those outside tries in the end record of a dry unit', async () => {
    let unit = await createUnit({ hitLimit: null, mutant: 'm', mode: 'dry' })
    let handlers = catchListeners()
    await import('../../../../adapters/mocha/preload/preload')
    let { Reporter } = Reflect.get(globalThis, Symbol.for('mootant.mocha')) as {
      Reporter: MochaReporter
    }
    let test = {
      titlePath: () => ['exits'],
      retriedTest: () => {},
      type: 'test' as const,
      timeout: () => 2000,
      file: unit.file!,
    }
    // eslint-disable-next-line unicorn/prefer-event-target -- Mocha's runners are EventEmitters.
    let runner = Object.assign(new EventEmitter(), {
      suite: { tests: [test], suites: [] },
      state: 'running' as const,
      abort: vi.fn(),
      _opts: {},
      total: 1,
    })
    Reflect.construct(Reporter, [runner, {}])
    let runtime = Reflect.get(globalThis, '__mootant') as MutantRuntime
    runtime.hit('a')
    runner.emit('start')
    runner.emit('test', test)
    runtime.hit('b')
    handlers.get('exit')!(1)
    let records = await readRecords(unit.out)
    let time = expect.any(Number) as unknown

    expect(records.slice(1)).toStrictEqual([
      { kind: 'run', time },
      {
        file: unit.file,
        name: 'exits',
        occurrence: 0,
        timeout: 2000,
        kind: 'open',
        time,
      },
      expect.objectContaining({
        covers: ['a', 'b'],
        kind: 'end',
        via: 'exit',
        total: 2,
        hits: 2,
      }),
    ])
  })

  it('sets an isolated unit up with its hit limit and without coverage', async () => {
    let unit = await createUnit({ mode: 'isolated', mutant: 'm', hitLimit: 1 })
    let handlers = catchListeners()
    await import('../../../../adapters/mocha/preload/preload')
    let runtime = Reflect.get(globalThis, '__mootant') as MutantRuntime
    runtime.hit('m')

    expect(() => runtime.hit('a')).toThrow('after 1 evaluations')

    handlers.get('exit')!(1)
    let records = await readRecords(unit.out)

    expect(runtime.coverage).toBeNull()
    expect(records.slice(1)).toStrictEqual([
      { time: expect.any(Number) as unknown, kind: 'reached', hits: 1 },
      { time: expect.any(Number) as unknown, kind: 'crossed', hits: 2 },
      expect.objectContaining({ covers: null, via: 'exit', total: 2 }),
    ])
  })

  it("puts a reporter class made from the loaded Mocha on a global symbol, whose records go through the unit's ending", async () => {
    let unit = await createUnit({ hitLimit: null, mutant: 'm', mode: 'dry' })
    let handlers = catchListeners()
    await import('../../../../adapters/mocha/preload/preload')
    let { reporters } = require(unit.mocha) as MochaClass
    let { Reporter } = Reflect.get(globalThis, Symbol.for('mootant.mocha')) as {
      Reporter: MochaReporter
    }
    // eslint-disable-next-line unicorn/prefer-event-target -- Mocha's runners are EventEmitters.
    let runner = Object.assign(new EventEmitter(), {
      suite: { suites: [], tests: [] },
      state: 'running' as const,
      abort: vi.fn(),
      _opts: {},
      total: 1,
    })
    let reporter = new Reporter(runner, {})
    let callback = vi.fn<(failures: number) => void>()
    runner.emit('start')
    handlers.get('uncaughtExceptionMonitor')!(new Error('in the run'))
    runner.emit('end')
    reporter.done(0, callback)
    handlers.get('exit')!(0)
    let records = await readRecords(unit.out)
    let time = expect.any(Number) as unknown

    expect(reporter).toBeInstanceOf(reporters.Base)
    expect(callback).toHaveBeenCalledExactlyOnceWith(0)
    expect(records.slice(1)).toStrictEqual([
      { kind: 'run', time },
      {
        message: 'in the run',
        kind: 'uncaught',
        state: 'running',
        reached: false,
        time,
      },
      expect.objectContaining({ kind: 'end', via: 'done' }),
    ])
  })
})
