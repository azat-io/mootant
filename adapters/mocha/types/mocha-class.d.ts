import type { MochaInstance } from './mocha-instance'
import type { MochaBase } from './mocha-base'

/**
 * Mocha's class, from `lib/mocha` of the project's Mocha, as much of it as
 * mootant wraps and extends.
 */
export interface MochaClass {
  /**
   * Methods every Mocha instance shares.
   */
  prototype: {
    /**
     * Loads the files with `require()` or `import()`, as Mocha's command line
     * does, and settles once every file ran.
     */
    loadFilesAsync(
      this: MochaInstance,
      ...parameters: unknown[]
    ): Promise<unknown>

    /**
     * Loads the files with `require()`, as `Mocha#run` does when nothing loaded
     * them before.
     */
    loadFiles(this: MochaInstance, ...parameters: unknown[]): unknown

    /**
     * Runs the global teardown fixtures; Mocha calls it after the run, when it
     * has some.
     */
    runGlobalTeardown(...parameters: unknown[]): Promise<unknown>

    /**
     * Runs the global setup fixtures; Mocha calls it before the run, when it
     * has some, and hands the context it resolves with to the teardown.
     */
    runGlobalSetup(...parameters: unknown[]): Promise<unknown>
  }

  /**
   * Mocha's reporters, among them the base class that mootant's reporter
   * extends.
   */
  reporters: { Base: MochaBase }
}
