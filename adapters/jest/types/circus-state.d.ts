/**
 * What the tracker reads of the state of jest-circus.
 */
export interface CircusState {
  /**
   * Block that holds the tests and blocks at the top of the file.
   */
  rootDescribeBlock: CircusBlock

  /**
   * Milliseconds a test or hook without its own timeout may run.
   */
  testTimeout: number
}

/**
 * Block of tests.
 */
interface CircusBlock {
  /**
   * Tests and blocks in the order of their definition, until circus shuffles
   * them after `run_start`.
   */
  children: (CircusBlock | CircusTest)[]

  /**
   * Kind of the child.
   */
  type: 'describeBlock'

  /**
   * Title given to `describe`, a part of the full names of its tests.
   */
  name: string
}

/**
 * Test in the tree of blocks.
 */
interface CircusTest {
  /**
   * Kind of the child.
   */
  type: 'test'

  /**
   * Title given to `test` or `it`, without the titles of its blocks.
   */
  name: string
}
