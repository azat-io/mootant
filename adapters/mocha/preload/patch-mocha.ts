import type { MochaInstance } from '../types/mocha-instance'
import type { MochaRecord } from '../types/mocha-record'
import type { MochaClass } from '../types/mocha-class'
import type { MochaUnit } from '../types/mocha-unit'

import { getErrorMessage } from '../../shared/get-error-message'

/**
 * Wraps the methods of Mocha's class that load the test files and run the
 * global fixtures, which no reporter event covers. Before either loader runs,
 * it narrows the files of the instance to the unit's: the `--file` files, then
 * the unit's test file, or Mocha's own list for a unit of the whole run. It
 * notes each file as Mocha starts loading it, ahead of the listeners of Mocha's
 * interfaces, writes `spec` once the file ran, and turns a throw or a rejection
 * of the load into a `load-error` that names the noted file before it passes
 * the error on. The global setup and teardown write `fixture` records as they
 * start, end or fail, and pass a failure on as well.
 *
 * @param mocha - Mocha's class, from `lib/mocha` of the project's Mocha.
 * @param unit - The `--file` files of the run and the unit's test file.
 * @param write - Writer of records.
 */
export function patchMocha(
  mocha: Pick<MochaClass, 'prototype'>,
  unit: Pick<MochaUnit, 'setup' | 'file'>,
  write: (record: MochaRecord) => void,
): void {
  let { prototype } = mocha
  let { runGlobalTeardown, runGlobalSetup, loadFilesAsync, loadFiles } =
    prototype

  /**
   * Narrows the files an instance is about to load to the unit's, and listens
   * to the events of the load.
   *
   * @param instance - Mocha instance about to load its files.
   * @returns Function that writes a `load-error` for an error of the load and
   *   throws the error again.
   */
  function prepare(instance: MochaInstance): (error: unknown) => never {
    let loading!: string
    if (unit.file !== null) {
      instance.files = [...unit.setup, unit.file]
    }
    instance.suite.prependListener(
      'pre-require',
      (_context: unknown, file: string) => {
        loading = file
      },
    )
    instance.suite.on('post-require', (_context: unknown, file: string) => {
      write({ kind: 'spec', file })
    })
    return error => {
      write({
        message: getErrorMessage(error),
        kind: 'load-error',
        file: loading,
      })
      throw error
    }
  }

  /**
   * Loads the files of the instance with Mocha's `loadFiles`.
   *
   * @param parameters - Arguments of Mocha's method.
   * @returns What Mocha's method returns.
   */
  function load(this: MochaInstance, ...parameters: unknown[]): unknown {
    let fail = prepare(this)
    try {
      return loadFiles.apply(this, parameters)
    } catch (error) {
      return fail(error)
    }
  }

  /**
   * Loads the files of the instance with Mocha's `loadFilesAsync`.
   *
   * @param parameters - Arguments of Mocha's method.
   * @returns What Mocha's method resolves with.
   */
  async function loadAsync(
    this: MochaInstance,
    ...parameters: unknown[]
  ): Promise<unknown> {
    let fail = prepare(this)
    try {
      return await loadFilesAsync.apply(this, parameters)
    } catch (error) {
      return fail(error)
    }
  }

  /**
   * Writes the records of the global fixtures around Mocha's method that runs
   * them.
   *
   * @param type - Which fixtures the method runs.
   * @param run - Mocha's method.
   * @returns The wrapped method.
   */
  function watchFixtures(
    type: 'teardown' | 'setup',
    run: (...parameters: unknown[]) => Promise<unknown>,
  ): (...parameters: unknown[]) => Promise<unknown> {
    /**
     * Runs the fixtures with Mocha's method.
     *
     * @param parameters - Arguments of Mocha's method.
     * @returns What Mocha's method resolves with.
     */
    async function fixtures(
      this: unknown,
      ...parameters: unknown[]
    ): Promise<unknown> {
      write({ kind: 'fixture', phase: 'start', message: null, type })
      try {
        let result = await run.apply(this, parameters)
        write({ kind: 'fixture', message: null, phase: 'end', type })
        return result
      } catch (error) {
        write({
          message: getErrorMessage(error),
          kind: 'fixture',
          phase: 'error',
          type,
        })
        throw error
      }
    }
    return fixtures
  }

  prototype.runGlobalTeardown = watchFixtures('teardown', runGlobalTeardown)
  prototype.runGlobalSetup = watchFixtures('setup', runGlobalSetup)
  prototype.loadFilesAsync = loadAsync
  prototype.loadFiles = load
}
