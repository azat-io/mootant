import { writeFile, readFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { realpathSync, existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { Module } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { ProcessUnit } from '../../../../adapters/shared/types/process-unit'

import { installModuleHooks } from '../../../../adapters/shared/preload/install-module-hooks'
import { installMutantRuntime } from '../../../../core/runtime/install-mutant-runtime'
import { enableCompileCache } from '../../../../adapters/shared/enable-compile-cache'
import { startUnit } from '../../../../adapters/shared/preload/start-unit'
import { captureClock } from '../../../../adapters/shared/capture-clock'

vi.mock(
  import('../../../../adapters/shared/preload/install-module-hooks'),
  () => ({ installModuleHooks: vi.fn(() => 'sync' as const) }),
)

vi.mock(import('../../../../adapters/shared/enable-compile-cache'), () => ({
  enableCompileCache: vi.fn<typeof enableCompileCache>(),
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
 * Receivers on `globalThis` as the calls of switched texts and of mootant's
 * reporter look them up.
 */
let global = globalThis as Record<
  symbol,
  ((value?: unknown) => void) | undefined
>

/**
 * Temporary directories of the test, removed after it.
 */
let directories: string[] = []

/**
 * Makes a unit as the main process passes it, with a field of the adapter's own
 * and a switch plan that switches nothing, in a process without
 * `BABEL_CACHE_PATH`, which the start of the unit sets.
 *
 * @returns What the process runs, in a new temporary directory.
 */
async function createUnit(): Promise<ProcessUnit> {
  vi.stubEnv('BABEL_CACHE_PATH', undefined)
  let directory = await mkdtemp(path.join(tmpdir(), 'mootant-start-'))
  directories.push(directory)
  let plan = path.join(directory, 'plan.json')
  await writeFile(plan, '{}')
  let unit: { expected: unknown[] } & ProcessUnit = {
    expected: [{ occurrence: 0, name: 'a' }],
    directory: path.join(directory, 'work'),
    out: path.join(directory, 'out.jsonl'),
    root: directory,
    commonjs: true,
    hitLimit: null,
    mutant: null,
    mode: 'dry',
    bail: false,
    plan,
  }
  return unit
}

/**
 * Reads the records of an out file.
 *
 * @param file - Path of the out file.
 * @returns Its records.
 */
async function readRecords(file: string): Promise<unknown[]> {
  let text = await readFile(file, 'utf8')
  return text
    .split('\n')
    .filter(line => line !== '')
    .map(line => JSON.parse(line) as unknown)
}

describe('startUnit', () => {
  afterEach(async () => {
    vi.restoreAllMocks()
    vi.clearAllMocks()
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.served'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.loaded'))
    Reflect.deleteProperty(globalThis, Symbol.for('mootant.reported'))
    await Promise.all(
      directories
        .splice(0)
        .map(directory => rm(directory, { recursive: true })),
    )
  })

  it('sets the unit up in order and notes the start', async () => {
    let unit = await createUnit()
    let receivers = false
    vi.mocked(installModuleHooks).mockImplementationOnce(() => {
      receivers = Object.hasOwn(globalThis, Symbol.for('mootant.served'))
      return 'sync'
    })
    let started = startUnit(captureClock(), unit, { loaded: () => {} })
    let [api, options] = vi.mocked(installModuleHooks).mock.calls[0]!
    let main = realpathSync(process.argv[1]!)
    let order = [
      vi.mocked(enableCompileCache).mock.invocationCallOrder[0]!,
      vi.mocked(installMutantRuntime).mock.invocationCallOrder[0]!,
      vi.mocked(installModuleHooks).mock.invocationCallOrder[0]!,
    ]

    expect(started.runtime).toBe(
      vi.mocked(installMutantRuntime).mock.results[0]!.value,
    )
    expect(vi.mocked(enableCompileCache)).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ register: expect.any(Function) as unknown }),
      unit.directory,
    )
    expect(order).toStrictEqual(order.toSorted((left, right) => left - right))
    expect(receivers).toBe(true)
    expect(api).toBe(vi.mocked(enableCompileCache).mock.calls[0]![0])
    expect(options.prototype).toBe(Module.prototype)
    expect(options.commonjs).toBe(true)
    expect(options.data).toStrictEqual({ plan: unit.plan, out: unit.out, main })
    expect(options.switcher.has(main)).toBe(true)
    expect(options.hooks.href).toBe(
      pathToFileURL(
        path.resolve(
          import.meta.dirname,
          '../../../../adapters/shared/preload/hooks.ts',
        ),
      ).href,
    )
    expect(existsSync(options.hooks)).toBe(true)
    await expect(readRecords(unit.out)).resolves.toStrictEqual([
      {
        time: expect.any(Number) as unknown,
        node: process.version,
        pid: process.pid,
        kind: 'start',
        hooks: 'sync',
      },
    ])
  })

  it('gives the module hooks no test file when the adapter takes no end of its evaluation', async () => {
    let unit = await createUnit()
    startUnit(captureClock(), unit, {})
    let [, options] = vi.mocked(installModuleHooks).mock.calls[0]!

    expect(options.data).toStrictEqual({
      plan: unit.plan,
      main: undefined,
      out: unit.out,
    })
    expect(options.switcher.has(realpathSync(process.argv[1]!))).toBe(false)
  })

  it("points BABEL_CACHE_PATH at babel.json beside the switch plan, which the tests' children do not get", async () => {
    let unit = await createUnit()
    vi.stubEnv('BABEL_CACHE_PATH', '/user/babel.json')
    startUnit(captureClock(), unit, {})
    let child = spawnSync(process.execPath, [
      '-e',
      'process.stdout.write(process.env.BABEL_CACHE_PATH ?? "")',
    ])

    expect(process.env['BABEL_CACHE_PATH']).toBe(
      path.join(path.dirname(unit.plan), 'babel.json'),
    )
    expect(String(child.stdout)).toBe('/user/babel.json')
  })

  it('takes the time of the start and of the clock when it is called', async () => {
    let unit = await createUnit()
    let clock = captureClock()
    vi.spyOn(clock, 'now').mockReturnValue(7)
    vi.spyOn(Date, 'now').mockReturnValue(1234)
    let started = startUnit(clock, unit, {})

    expect(started.started).toBe(7)
    await expect(readRecords(unit.out)).resolves.toStrictEqual([
      {
        node: process.version,
        pid: process.pid,
        kind: 'start',
        hooks: 'sync',
        time: 1234,
      },
    ])
  })

  it('writes loaded and served files and the adapter records to the out file', async () => {
    let unit = await createUnit()
    let started = startUnit(captureClock(), unit, {})
    let [, options] = vi.mocked(installModuleHooks).mock.calls[0]!
    options.record('/a.js')
    options.record('/a.js')
    global[Symbol.for('mootant.served')]?.('/b.js')
    started.write({ kind: 'other' })

    await expect(readRecords(unit.out)).resolves.toStrictEqual([
      expect.objectContaining({ kind: 'start' }),
      { file: '/a.js', kind: 'load' },
      { kind: 'served', file: '/b.js' },
      { kind: 'other' },
    ])
  })

  it('installs the receivers the adapter has', async () => {
    let unit = await createUnit()
    let reported = vi.fn<(record: unknown, error: unknown) => void>()
    let loaded = vi.fn<() => void>()
    startUnit(captureClock(), unit, { reported, loaded })
    global[Symbol.for('mootant.reported')]?.({ kind: 'failure' })
    global[Symbol.for('mootant.loaded')]?.()

    expect(reported).toHaveBeenCalledExactlyOnceWith({ kind: 'failure' })
    expect(loaded).toHaveBeenCalledExactlyOnceWith()
  })

  it('installs no receiver the adapter does not have', async () => {
    startUnit(captureClock(), await createUnit(), {})

    expect(Object.hasOwn(globalThis, Symbol.for('mootant.served'))).toBe(true)
    expect(Object.hasOwn(globalThis, Symbol.for('mootant.reported'))).toBe(
      false,
    )
    expect(Object.hasOwn(globalThis, Symbol.for('mootant.loaded'))).toBe(false)
  })
})
