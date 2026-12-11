import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'

import type { MochaRecord } from '../../../../adapters/mocha/types/mocha-record'

import { patchMocha } from '../../../../adapters/mocha/preload/patch-mocha'

/**
 * Files of the fake runs: a `--file` file, then the files of the spec.
 */
const FILES = ['/p/setup.js', '/p/test/a.js', '/p/test/b.js']

/**
 * Makes a fake of Mocha's class, patched for a unit. Its loaders emit
 * `pre-require`, run the file and emit `post-require` for each file in turn, as
 * Mocha's do, the asynchronous one awaiting each file, and its fixture methods
 * run the fixtures and resolve with the context. Each test gets a class of its
 * own, since the patch replaces methods of the prototype.
 *
 * @param unit - The `--file` files of the run and the unit's test file.
 * @param run - Runs a file, or the fixtures of a type, with the instance; may
 *   throw or reject.
 * @returns An instance with Mocha's list of files, and the records written.
 */
function createMocha(
  unit: { file: string | null; setup: string[] },
  run: (name: string, instance: object) => unknown = () => {},
): {
  instance: {
    runGlobalTeardown(context?: object): Promise<unknown>
    loadFilesAsync(options?: object): Promise<unknown>
    runGlobalSetup(context?: object): Promise<unknown>
    loadFiles(callback?: () => void): unknown
    suite: EventEmitter
    files: string[]
  }
  records: MochaRecord[]
} {
  /**
   * Fake of Mocha's class with the four methods mootant wraps.
   */
  class Mocha {
    /**
     * Root suite, which emits the events of the load.
     */
    // eslint-disable-next-line unicorn/prefer-event-target -- Mocha's suites are EventEmitters.
    public suite = new EventEmitter()

    /**
     * Files to load, as Mocha collected them.
     */
    public files = [...FILES]

    /**
     * Loads the files one after another.
     *
     * @returns Nothing, as Mocha's method.
     */
    public async loadFilesAsync(): Promise<void> {
      for (let file of this.files) {
        this.suite.emit('pre-require', globalThis, file, this)
        // eslint-disable-next-line no-await-in-loop -- Mocha loads the files one after another.
        await run(file, this)
        this.suite.emit('post-require', globalThis, file, this)
      }
    }

    /**
     * Loads the files one after another, synchronously.
     *
     * @param callback - Called once every file ran.
     */
    public loadFiles(callback?: () => void): void {
      for (let file of this.files) {
        this.suite.emit('pre-require', globalThis, file, this)
        run(file, this)
        this.suite.emit('post-require', globalThis, file, this)
      }
      callback?.()
    }

    /**
     * Runs the global setup fixtures.
     *
     * @param context - Context of the fixtures.
     * @returns The context.
     */
    public async runGlobalSetup(context: object = {}): Promise<object> {
      await run('setup', this)
      return context
    }

    /**
     * Runs the global teardown fixtures.
     *
     * @returns Nothing, as Mocha's method.
     */
    public async runGlobalTeardown(): Promise<void> {
      await run('teardown', this)
    }
  }
  let records: MochaRecord[] = []
  patchMocha(Mocha, unit, record => {
    records.push(record)
  })
  return { instance: new Mocha(), records }
}

describe('patchMocha', () => {
  it('loads the setup files, then the test file of the unit', async () => {
    let loaded: string[] = []
    let { instance, records } = createMocha(
      { setup: ['/p/setup.js'], file: '/p/test/b.js' },
      name => {
        loaded.push(name)
      },
    )

    await expect(instance.loadFilesAsync()).resolves.toBeUndefined()
    expect(loaded).toStrictEqual(['/p/setup.js', '/p/test/b.js'])
    expect(instance.files).toStrictEqual(['/p/setup.js', '/p/test/b.js'])
    expect(records).toStrictEqual([
      { file: '/p/setup.js', kind: 'spec' },
      { file: '/p/test/b.js', kind: 'spec' },
    ])
  })

  it('keeps the files Mocha collected for a unit of the whole run', async () => {
    let loaded: string[] = []
    let { instance, records } = createMocha(
      { setup: ['/p/setup.js'], file: null },
      name => {
        loaded.push(name)
      },
    )
    await instance.loadFilesAsync()

    expect(loaded).toStrictEqual(FILES)
    expect(records).toStrictEqual(FILES.map(file => ({ kind: 'spec', file })))
  })

  it('narrows the files of the synchronous loader and passes its arguments on', () => {
    let loaded: string[] = []
    let { instance, records } = createMocha(
      { file: '/p/test/a.js', setup: [] },
      name => {
        loaded.push(name)
      },
    )
    let callback = vi.fn<() => void>()
    instance.loadFiles(callback)

    expect(loaded).toStrictEqual(['/p/test/a.js'])
    expect(callback).toHaveBeenCalledExactlyOnceWith()
    expect(records).toStrictEqual([{ file: '/p/test/a.js', kind: 'spec' }])
  })

  it('writes a load error that names the file that threw, and throws the error again', () => {
    let error = new Error('Unexpected token\n    at a.js:1')
    let { instance, records } = createMocha(
      { setup: ['/p/setup.js'], file: '/p/test/a.js' },
      name => {
        if (name === '/p/test/a.js') {
          throw error
        }
      },
    )
    let thrown: unknown = null
    try {
      instance.loadFiles()
    } catch (error_) {
      thrown = error_
    }

    expect(thrown).toBe(error)
    expect(records).toStrictEqual([
      { file: '/p/setup.js', kind: 'spec' },
      { message: 'Unexpected token', file: '/p/test/a.js', kind: 'load-error' },
    ])
  })

  it('writes a load error for a rejected load, and rejects with the error', async () => {
    let error = new Error('Cannot find module')
    let { instance, records } = createMocha(
      { file: '/p/test/b.js', setup: [] },
      async () => {
        await Promise.resolve()
        throw error
      },
    )

    await expect(instance.loadFilesAsync()).rejects.toBe(error)
    expect(records).toStrictEqual([
      {
        message: 'Cannot find module',
        file: '/p/test/b.js',
        kind: 'load-error',
      },
    ])
  })

  it('notes the file before listeners that were there first, which may throw', async () => {
    let error = new Error('describe.skip is forbidden')
    let { instance, records } = createMocha({
      setup: ['/p/setup.js'],
      file: '/p/test/b.js',
    })
    instance.suite.on('pre-require', (_context: unknown, file: string) => {
      if (file === '/p/test/b.js') {
        throw error
      }
    })

    await expect(instance.loadFilesAsync()).rejects.toBe(error)
    expect(records).toStrictEqual([
      { file: '/p/setup.js', kind: 'spec' },
      {
        message: 'describe.skip is forbidden',
        file: '/p/test/b.js',
        kind: 'load-error',
      },
    ])
  })

  it('writes the records of the global setup around it, with its instance and context', async () => {
    let seen: { instance: object; written: number }[] = []
    let { instance, records } = createMocha(
      { file: '/p/test/a.js', setup: [] },
      (_name, self) => {
        seen.push({ written: records.length, instance: self })
      },
    )
    let context = { port: 1 }

    await expect(instance.runGlobalSetup(context)).resolves.toBe(context)
    expect(seen).toStrictEqual([{ written: 1, instance }])
    expect(records).toStrictEqual([
      { kind: 'fixture', phase: 'start', message: null, type: 'setup' },
      { kind: 'fixture', message: null, type: 'setup', phase: 'end' },
    ])
  })

  it('writes the failure of the global teardown, and rejects with the error', async () => {
    let error = new Error('server is not running')
    let { instance, records } = createMocha(
      { file: '/p/test/a.js', setup: [] },
      async name => {
        await Promise.resolve()
        if (name === 'teardown') {
          throw error
        }
      },
    )

    await expect(instance.runGlobalTeardown({})).rejects.toBe(error)
    expect(records).toStrictEqual([
      { type: 'teardown', kind: 'fixture', phase: 'start', message: null },
      {
        message: 'server is not running',
        type: 'teardown',
        kind: 'fixture',
        phase: 'error',
      },
    ])
  })
})
