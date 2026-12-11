/**
 * Part of the end record of a test process that shared code reads: what the
 * code read and loaded. Each adapter's end record adds facts of its own.
 */
export interface UnitEndRecord {
  /**
   * Names of the environment variables the code read, or `*` when it listed
   * them all, sorted.
   */
  environment: string[]

  /**
   * Files and directories among `files` that the code changed itself, sorted.
   */
  modified: string[]

  /**
   * Absolute paths in Node's `require` cache at the exit.
   */
  required: string[]

  /**
   * Files and directories the code read through `node:fs` that count as inputs
   * (`createInputFilter`), a missing one included, sorted.
   */
  files: string[]

  /**
   * Tag of the record a test process writes as it exits.
   */
  kind: 'end'
}
