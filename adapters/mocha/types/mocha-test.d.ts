/**
 * A test of Mocha's, or a clone Mocha runs it again with, as much of it as
 * mootant's tracker reads.
 */
export interface MochaTest {
  /**
   * Gives the test a clone retries, or undefined for a test that is no clone.
   */
  retriedTest(): MochaTest | undefined

  /**
   * Gives the titles of the test's suites, the root's left out, then its own.
   */
  titlePath(): string[]

  /**
   * Gives Mocha's timeout of the test in milliseconds, 0 for none.
   */
  timeout(): number

  /**
   * Absolute path of the file that defined the test, if Mocha knows it.
   */
  file?: string

  /**
   * Kind of Mocha's runnable.
   */
  type: 'test'
}
