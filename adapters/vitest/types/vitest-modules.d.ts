/**
 * Files of the project's Vitest that mootant's runner imports in a worker
 * (`importVitest`), by real path.
 */
export interface VitestModules {
  /**
   * Entry of `vitest/runtime`.
   */
  runtime: string

  /**
   * Entry of `vitest`.
   */
  vitest: string
}
