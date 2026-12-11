/**
 * A hook of Mocha's, as much of it as mootant's tracker reads.
 */
export interface MochaHook {
  /**
   * Title Mocha gave the hook as it was defined, before it names the test or
   * suite the hook runs for: `"before all" hook`, `"after all" hook`, `"before
   * each" hook` or `"after each" hook`, with `: ` and the hook's own title
   * after it if it has one. Mocha sets it before the hook first runs.
   */
  originalTitle: string

  /**
   * Gives Mocha's timeout of the hook in milliseconds, 0 for none.
   */
  timeout(): number

  /**
   * Kind of Mocha's runnable.
   */
  type: 'hook'
}
