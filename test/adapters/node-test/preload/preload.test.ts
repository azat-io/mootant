import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { NodeTestRecord } from '../../../../adapters/node-test/types/node-test-record'
import type { InputTracking } from '../../../../adapters/shared/types/input-tracking'
import type { TryContext } from '../../../../adapters/node-test/types/try-context'

import { installModuleHooks } from '../../../../adapters/shared/preload/install-module-hooks'
import { createTryTracker } from '../../../../adapters/node-test/preload/create-try-tracker'
import { enableCompileCache } from '../../../../adapters/shared/enable-compile-cache'
import { trackInputs } from '../../../../adapters/shared/track-inputs'

vi.mock(import('node:test'), () => ({ beforeEach: vi.fn() }) as never)

vi.mock(import('node:worker_threads'), () => ({ isMainThread: true }) as never)

vi.mock(
  import('../../../../adapters/shared/preload/install-module-hooks'),
  () => ({ installModuleHooks: vi.fn(() => 'sync' as const) }),
)

vi.mock(
  import('../../../../adapters/node-test/preload/create-try-tracker'),
  async importOriginal => {
    let actual = await importOriginal()
    return { createTryTracker: vi.fn(actual.createTryTracker) }
  },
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

vi.mock(import('../../../../core/runtime/install-mutant-runtime'), () => ({
  installMutantRuntime: vi.fn(() => ({
    none: { [Symbol.iterator]: () => [][Symbol.iterator]() },
    cut: <Value>(array: Value[]) => array,
    hitAny: () => false,
    hitLimit: Infinity,
    gap: Symbol('gap'),
    hit: () => false,
    coverage: null,
    reached: false,
    active: null,
    hits: 0,
  })),
}))

/**
 * Reads the records of an out file.
 *
 * @param file - Path of the out file.
 * @returns Its records.
 */
async function readRecords(file: string): Promise<NodeTestRecord[]> {
  let text = await readFile(file, 'utf8')
  return text
    .split('\n')
    .filter(line => line !== '')
    .map(line => JSON.parse(line) as NodeTestRecord)
}

/**
 * Gives the mocked root `beforeEach` of node:test.
 *
 * @returns The mock the preload registers its hook with.
 */
async function getRootBeforeEach(): Promise<
  ReturnType<typeof vi.fn<(hook: unknown) => void>>
> {
  let nodeTest = await import('node:test')
  return vi.mocked(nodeTest.beforeEach) as never
}

describe('preload', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    vi.resetModules()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    delete process.env['MOOTANT_UNIT']
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.served'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.loaded'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.reported'))
  })

  it('does nothing in a process that is not a unit', async () => {
    let on = vi.spyOn(process, 'on')
    await import('../../../../adapters/node-test/preload/preload')

    expect(vi.mocked(installModuleHooks)).not.toHaveBeenCalled()
    expect(vi.mocked(enableCompileCache)).not.toHaveBeenCalled()
    await expect(getRootBeforeEach()).resolves.not.toHaveBeenCalled()
    expect(on).not.toHaveBeenCalled()
  })

  it('wires the hooks, the tracker and the listeners of a unit', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-preload-'))
    let plan = path.join(directory, 'plan.json')
    let out = path.join(directory, 'out.jsonl')
    await writeFile(plan, '{}')
    vi.stubEnv('BABEL_CACHE_PATH', undefined)
    process.env['MOOTANT_UNIT'] = JSON.stringify({
      directory: path.join(directory, 'work'),
      root: directory,
      commonjs: true,
      hitLimit: null,
      mutant: null,
      expected: [],
      mode: 'dry',
      bail: false,
      plan,
      out,
    })
    let handlers = new Map<string, (value: unknown) => void>()
    vi.spyOn(process, 'on').mockImplementation((event, handler) => {
      handlers.set(String(event), handler as (value: unknown) => void)
      return process
    })
    await import('../../../../adapters/node-test/preload/preload')

    expect(process.env['MOOTANT_UNIT']).toBeUndefined()
    expect(vi.mocked(enableCompileCache)).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ register: expect.any(Function) as unknown }),
      path.join(directory, 'work'),
    )
    expect(
      vi.mocked(enableCompileCache).mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(trackInputs).mock.invocationCallOrder[0]!)

    let [api, options] = vi.mocked(installModuleHooks).mock.calls[0]!

    expect(typeof api.register).toBe('function')
    expect(options.commonjs).toBe(true)
    expect(options.hooks.href).toMatch(/\/shared\/preload\/hooks\.ts$/u)
    expect(options.data).toStrictEqual({
      main: expect.any(String) as unknown,
      plan,
      out,
    })
    expect(vi.mocked(trackInputs)).toHaveBeenCalledWith(
      { directory: path.join(directory, 'work'), root: directory },
      { ignored: ['NODE_TEST_CONTEXT', 'FORCE_COLOR', 'BABEL_CACHE_PATH'] },
    )
    expect(process.env['BABEL_CACHE_PATH']).toBe(
      path.join(directory, 'babel.json'),
    )

    let global = globalThis as Record<
      symbol,
      ((value?: unknown) => void) | undefined
    >
    global[Symbol.for('mootant.served')]?.('/a.js')
    global[Symbol.for('mootant.loaded')]?.()
    global[Symbol.for('mootant.reported')]?.({
      kind: 'root-hook',
      message: 'm',
    })
    global[Symbol.for('mootant.reported')]?.({
      failed: false,
      kind: 'todo',
    })
    let [open] = (await getRootBeforeEach()).mock.calls[0]! as [
      (context: TryContext) => void,
    ]
    let context: TryContext = {
      after: () => {},
      fullName: 'a',
      passed: true,
      error: null,
    }
    open(context)
    handlers.get('uncaughtExceptionMonitor')!(new Error('thrown'))
    handlers.get('unhandledRejection')!(new Error('rejected'))
    handlers.get('exit')!(0)
    let records = await readRecords(out)

    expect(records[0]).toMatchObject({
      node: process.version,
      pid: process.pid,
      kind: 'start',
      hooks: 'sync',
    })
    expect(records.slice(1, -1)).toStrictEqual([
      { kind: 'served', file: '/a.js' },
      { kind: 'loaded' },
      { kind: 'root-hook', message: 'm' },
      { failed: false, kind: 'todo' },
      { occurrence: 0, kind: 'open', name: 'a', seq: 0 },
      {
        message: 'thrown',
        kind: 'error',
        load: false,
        tries: [0],
        hits: 0,
      },
      {
        message: 'rejected',
        kind: 'error',
        load: false,
        tries: [0],
        hits: 0,
      },
      expect.objectContaining({ unfinished: true, kind: 'try' }),
    ])
    expect(records.at(-1)).toMatchObject({
      required: expect.any(Array) as unknown,
      environment: ['A'],
      kind: 'end',
      code: 0,
    })

    await rm(directory, { recursive: true })
  })

  it('writes each variable and file read for the first time after the end record, as by the exit listeners of the project, as a late record', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-preload-'))
    let plan = path.join(directory, 'plan.json')
    let out = path.join(directory, 'out.jsonl')
    await writeFile(plan, '{}')
    vi.stubEnv('BABEL_CACHE_PATH', undefined)
    process.env['MOOTANT_UNIT'] = JSON.stringify({
      directory: path.join(directory, 'work'),
      root: directory,
      commonjs: true,
      hitLimit: null,
      mutant: null,
      expected: [],
      mode: 'dry',
      bail: false,
      plan,
      out,
    })
    let handlers = new Map<string, (value: unknown) => void>()
    vi.spyOn(process, 'on').mockImplementation((event, handler) => {
      handlers.set(String(event), handler as (value: unknown) => void)
      return process
    })
    let receive: Parameters<InputTracking['follow']>[0] = () => {}
    vi.mocked(trackInputs).mockImplementationOnce(() => ({
      follow: next => {
        receive = next
        return { environment: ['A'], modified: [], files: [] }
      },
      stop: () => ({ environment: ['A'], modified: [], files: [] }),
      skipped: new Set<string>(),
      files: new Set<string>(),
      real: {},
    }))
    await import('../../../../adapters/node-test/preload/preload')
    handlers.get('exit')!(1)
    receive({ environment: ['LATE'], files: [] })
    receive({ files: ['/p/late.json'], environment: [] })
    let records = await readRecords(out)

    expect(records.slice(-3)).toStrictEqual([
      expect.objectContaining({ environment: ['A'], kind: 'end', code: 1 }),
      { environment: ['LATE'], kind: 'late', covers: [], files: [], hits: 0 },
      {
        files: ['/p/late.json'],
        environment: [],
        kind: 'late',
        covers: [],
        hits: 0,
      },
    ])

    await rm(directory, { recursive: true })
  })

  it.each([
    ['dry', [1, 2]],
    ['isolated', []],
  ] as const)(
    'in a %s unit, writes the site evaluations after the end record, as by the exit listeners of the project, as late records at %j, without sites',
    async (mode, counts) => {
      let directory = await mkdtemp(path.join(tmpdir(), 'mootant-preload-'))
      let plan = path.join(directory, 'plan.json')
      let out = path.join(directory, 'out.jsonl')
      await writeFile(plan, '{}')
      vi.stubEnv('BABEL_CACHE_PATH', undefined)
      process.env['MOOTANT_UNIT'] = JSON.stringify({
        directory: path.join(directory, 'work'),
        root: directory,
        commonjs: true,
        hitLimit: null,
        mutant: null,
        expected: [],
        bail: false,
        plan,
        mode,
        out,
      })
      let handlers = new Map<string, (value: unknown) => void>()
      vi.spyOn(process, 'on').mockImplementation((event, handler) => {
        handlers.set(String(event), handler as (value: unknown) => void)
        return process
      })
      await import('../../../../adapters/node-test/preload/preload')
      handlers.get('exit')!(0)
      let [{ runtime }] = vi.mocked(createTryTracker).mock.calls[0]!
      for (let index = 0; index < 3; index++) {
        runtime.coverage?.add('a')
      }
      let records = await readRecords(out)

      expect(records.filter(record => record.kind === 'late')).toStrictEqual(
        counts.map(hits => ({
          environment: [],
          kind: 'late',
          covers: [],
          files: [],
          hits,
        })),
      )

      await rm(directory, { recursive: true })
    },
  )

  it('calls no receiver before the tracker exists', async () => {
    let directory = await mkdtemp(path.join(tmpdir(), 'mootant-preload-'))
    let plan = path.join(directory, 'plan.json')
    let out = path.join(directory, 'out.jsonl')
    await writeFile(plan, '{}')
    vi.stubEnv('BABEL_CACHE_PATH', undefined)
    process.env['MOOTANT_UNIT'] = JSON.stringify({
      directory: path.join(directory, 'work'),
      root: directory,
      commonjs: true,
      hitLimit: null,
      mutant: null,
      expected: [],
      mode: 'dry',
      bail: false,
      plan,
      out,
    })
    vi.spyOn(process, 'on').mockReturnValue(process)
    let create = vi.mocked(createTryTracker).getMockImplementation()!
    let written = ''
    vi.mocked(createTryTracker).mockImplementationOnce(options => {
      written = readFileSync(out, 'utf8')
      return create(options)
    })
    await import('../../../../adapters/node-test/preload/preload')

    expect(
      written
        .split('\n')
        .filter(line => line !== '')
        .map(line => (JSON.parse(line) as NodeTestRecord).kind),
    ).toStrictEqual(['start'])
    await expect(readFile(out, 'utf8')).resolves.toBe(written)

    await rm(directory, { recursive: true })
  })
})
