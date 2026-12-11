/**
 * What the main process knows of a running test process, from which a watchdog
 * decides its deadline. Its records are those of the adapter's preload.
 */
export interface ProcessWatch<Entry> {
  /**
   * Records the process wrote so far, in order.
   */
  records: Entry[]

  /**
   * Epoch milliseconds when the process was started, or got its unit as a
   * spare.
   */
  spawned: number

  /**
   * Epoch milliseconds when the last record arrived, or `spawned` before any
   * did.
   */
  last: number
}
