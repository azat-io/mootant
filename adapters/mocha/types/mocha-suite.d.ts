import type { MochaTest } from './mocha-test'

/**
 * A suite of Mocha's, as much of it as mootant's tracker reads.
 */
export interface MochaSuite {
  /**
   * Suites inside the suite, in the order they were defined.
   */
  suites: MochaSuite[]

  /**
   * Tests of the suite itself, in the order they were defined.
   */
  tests: MochaTest[]
}
