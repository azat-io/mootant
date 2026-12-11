/**
 * Record a test process writes after its end record, as code keeps running once
 * the end record is written, such as the project's own exit listeners. The main
 * side folds it into the end record (`foldLateRecords`).
 */
export interface LateRecord {
  /**
   * Names of the environment variables read after the end record for the first
   * time, `*` included, one or none.
   */
  environment: string[]

  /**
   * Ids of the sites evaluated after the end record for the first time that are
   * not among its sites, one or none; none where the process counts no site
   * after the end record, as in isolated units and node-test's.
   */
  covers: string[]

  /**
   * Files and directories that count as inputs read after the end record for
   * the first time, one or none.
   */
  files: string[]

  /**
   * Site evaluations since the end record as this record was written; 0 where
   * the process does not count them, as in isolated units, and in node-test's
   * records of a read.
   */
  hits: number

  /**
   * Kind of the record: after the end record, the code read a variable or file
   * or evaluated a site for the first time, or the count of evaluations since
   * the end record reached a power of two.
   */
  kind: 'late'
}
