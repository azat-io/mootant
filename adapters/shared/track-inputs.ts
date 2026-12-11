import type { InputTracking } from './types/input-tracking'

import { createInputFilter } from './create-input-filter'
import { trackEnvironment } from './track-environment'
import { trackFileInputs } from './track-file-inputs'

/**
 * Starts recording what the code of a test process or worker reads: the files
 * and directories read through `node:fs` that count as inputs, inside the
 * project root or outside it (`createInputFilter`), those of them it changed
 * itself, and the environment variables, apart from those the test runner reads
 * on its own, and apart from reads of the names in `skipped` while they are in
 * it. Once `follow` returned what was read, each variable and file read for the
 * first time goes to its receiver as it is read, with no read held back by a
 * listing of the variables (`late`), since the process may end before the
 * listing does; before it returns, the reads a listing deferred are taken in,
 * as `stop` takes them.
 *
 * @param places - Project root and work directory of the run, which decide what
 *   counts.
 * @param places.directory - Work directory of the run.
 * @param places.root - Project root.
 * @param environment - Variables the test runner reads on its own and the
 *   holder of its `metaEnv`, if any, as `trackEnvironment` takes them; passed
 *   to each of its calls, with `late` from `follow` on.
 * @returns The files read so far, `process.env` as Node made it, the names
 *   whose reads go unrecorded, the function that returns what was read and
 *   hands on what is read for the first time from then on, and the one that
 *   stops recording and returns what was read.
 */
export function trackInputs(
  places: { directory: string; root: string },
  environment: Parameters<typeof trackEnvironment>[0],
): InputTracking {
  let variables = new Set<string>()
  let skipped = new Set<string>()
  let receive: Parameters<InputTracking['follow']>[0] | null = null
  let tracking = trackFileInputs(createInputFilter(places), file => {
    receive?.({ environment: [], files: [file] })
  })

  /**
   * Records the name of a variable read, unless its reads go unrecorded, and
   * hands a name read for the first time to the receiver of `follow`, if any.
   *
   * @param name - Name of the variable, or `*`.
   */
  function record(name: string): void {
    if (!skipped.has(name) && !variables.has(name)) {
      variables.add(name)
      receive?.({ environment: [name], files: [] })
    }
  }

  let real = trackEnvironment(environment, record)
  return {
    follow: next => {
      trackEnvironment({ ...environment, late: true }, record)
      let read = {
        environment: [...variables].toSorted(),
        ...tracking.list(),
      }
      receive = next
      return read
    },
    stop: () => {
      let { modified, files } = tracking.stop()
      trackEnvironment(environment, null)
      return {
        environment: [...variables].toSorted(),
        modified,
        files,
      }
    },
    files: tracking.files,
    skipped,
    real,
  }
}
