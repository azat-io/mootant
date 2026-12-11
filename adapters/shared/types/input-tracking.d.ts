/**
 * What the code of a test process or worker reads while the tracking runs
 * (`trackInputs`).
 */
export interface InputTracking {
  /**
   * Returns what the code read so far, as `stop` does, and goes on recording:
   * from then on, each variable the code reads for the first time, `*`
   * included, and each file it reads for the first time that counts go to
   * `receive` as they are read, one per call; a listing of the variables holds
   * back no read (`trackEnvironment`'s `late`), since the process may end
   * before the listing does.
   *
   * @param receive - Receives the name of a variable in `environment`, or the
   *   path of a file in `files`.
   * @returns What `stop` returns.
   */
  follow(receive: (read: { environment: string[]; files: string[] }) => void): {
    environment: string[]
    modified: string[]
    files: string[]
  }

  /**
   * Stops recording what the code reads.
   *
   * @returns Each sorted: the names of the environment variables read, `*` when
   *   the code listed them all, the files read that the code changed itself,
   *   and the files read.
   */
  stop(): { environment: string[]; modified: string[]; files: string[] }

  /**
   * Files and directories read so far through `node:fs` that count as inputs
   * (`createInputFilter`), a missing one included, that the code had not
   * written before; the set stays live until `stop`.
   */
  files: ReadonlySet<string>

  /**
   * `process.env` as Node made it, which reports nothing.
   */
  real: NodeJS.ProcessEnv

  /**
   * Names of the variables whose reads go unrecorded while they are in it; the
   * test runner adds and removes them around code of its own that reads them
   * where no code of the project runs.
   */
  skipped: Set<string>
}
