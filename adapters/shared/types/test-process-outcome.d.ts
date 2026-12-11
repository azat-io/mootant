/**
 * What a test process left behind once it ended. Its records are those of the
 * adapter's preload.
 */
export interface TestProcessOutcome<Entry> {
  /**
   * Signal that ended it, such as `SIGKILL`, or null.
   */
  signal: string | null

  /**
   * Exit code, or null when a signal ended it.
   */
  code: number | null

  /**
   * Whether a process of its group outlived it, or the watchdog stopped it:
   * either way what that group held, such as a port, may stay taken for a
   * moment after the group was stopped.
   */
  lingering: boolean

  /**
   * Records it wrote, in order; a line cut off by a stopped process is left
   * out.
   */
  records: Entry[]

  /**
   * Epoch milliseconds when it was started, or got its unit as a spare.
   */
  spawned: number

  /**
   * Epoch milliseconds when it exited.
   */
  exited: number

  /**
   * Whether the watchdog stopped it past its deadline.
   */
  hung: boolean
}
