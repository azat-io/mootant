/**
 * Records of a Mocha unit that no reporter event writes: an uncaught error, and
 * the end of the unit when Mocha's `done` never came. Mootant's reporter and
 * tracker fill the state these records read.
 */
export interface MochaEnding {
  /**
   * Mocha's runner, once mootant's reporter has it; null before.
   */
  runner: { state: 'running' | 'stopped' | 'idle' } | null

  /**
   * Writes the end record, the first time only: at Mocha's `done`, or at the
   * exit when `done` never came. From then on it writes a `late` record for
   * each variable and file read for the first time, and in a dry run for each
   * site evaluated for the first time that the end record does not list, and
   * for the count of evaluations since the end record at each power of two.
   */
  end(via: 'done' | 'exit'): void

  /**
   * Writes an `uncaught` record for an error that reached the process.
   */
  uncaught(error: unknown): void

  /**
   * Ids of the sites the open try evaluated so far, which the tracker sets as
   * the try begins and clears as it closes; null while no try is open or when
   * the unit collects no coverage. A try still open at the end, as at an exit
   * in a test, writes no record, so the end record counts these sites with
   * those outside tries.
   */
  trying: Set<string> | null

  /**
   * Site evaluations of the tries so far, which the tracker adds to as it
   * closes each try; the others count as outside tries.
   */
  tried: number
}
