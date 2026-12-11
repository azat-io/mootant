import type { TestContext } from 'node:test'

import { isMainThread } from 'node:worker_threads'
import * as moduleApi from 'node:module'
import { beforeEach } from 'node:test'

import type { NodeTestRecord, NodeTestReport } from '../types/node-test-record'
import type { NodeTestUnit } from '../types/node-test-unit'
import type { TryTracker } from '../types/try-tracker'

import { countLate } from '../../shared/preload/count-late'
import { startUnit } from '../../shared/preload/start-unit'
import { captureClock } from '../../shared/capture-clock'
import { readUnit } from '../../shared/preload/read-unit'
import { trackInputs } from '../../shared/track-inputs'
import { createTryTracker } from './create-try-tracker'

/**
 * Variables node:test reads on its own, which say nothing about the tests, and
 * the one `startUnit` sets for the cache of `@babel/register`. Test code may
 * read `FORCE_COLOR` too, so the session's settings hold its hash.
 */
const NODE_TEST_VARIABLES = [
  'NODE_TEST_CONTEXT',
  'FORCE_COLOR',
  'BABEL_CACHE_PATH',
]

/**
 * Tracker of the tries of the unit, made right after the unit started; the
 * receivers that call it run only once test code runs.
 */
let tracker!: TryTracker

/**
 * Preload of mootant's node:test processes, the first `--import` of a test
 * process, or its first `--require` when the project's flags require modules,
 * since Node runs every `--require` before any `--import`; it has no top-level
 * `await`, so `require()` can load it. With a legacy loader, the first
 * `--require` of the command line is a module that requires it in the main
 * thread only (`writeMainThreadPreload`). It captures the clock
 * (`captureClock`) and reads the unit, which the process may wait for
 * (`readUnit`). In the process of a unit it then starts the unit (`startUnit`):
 * it turns the compile cache on, which Node writes as the process exits,
 * installs the mutant runtime, takes the records of mootant's reporter, passing
 * its todo tests to the tracker, installs the module hooks that switch modules
 * and notes the start. Right after, it starts recording what the code reads
 * (`trackInputs`), makes the tracker, which sets the runtime up, and registers
 * a root `beforeEach` hook that tracks tries and listeners for uncaught errors
 * and the exit. The end record of the exit takes what the code read so far; the
 * project's own exit listeners run after this one, so each variable or file
 * they read for the first time is written as a `late` record as it is read
 * (`InputTracking.follow`), and in a dry run so is the count of site
 * evaluations since the end record each time it reaches a power of two
 * (`countLate`). In any other process or thread that loads it, such as one the
 * test code forked, it does nothing more.
 */
let clock = captureClock()
let unit = readUnit(process, isMainThread)
if (unit !== null) {
  let session = startUnit(clock, unit, {
    reported: (record: NodeTestReport, error) => {
      session.write(record)
      if (record.kind === 'todo') {
        tracker.todo(error)
      }
    },
    loaded: () => {
      tracker.loaded()
    },
  })
  let { runtime, started, write } = session
  let inputs = trackInputs(
    { directory: unit.directory, root: unit.root },
    { ignored: NODE_TEST_VARIABLES },
  )
  tracker = createTryTracker({
    unit: unit as NodeTestUnit,
    now: clock.now,
    runtime,
    started,
    write,
  })
  let require = moduleApi.createRequire(import.meta.url)
  beforeEach(context => {
    tracker.open(context as TestContext)
  })
  process.on('uncaughtExceptionMonitor', error => {
    tracker.error(error)
  })
  process.on('unhandledRejection', error => {
    tracker.error(error)
  })
  process.on('exit', code => {
    tracker.exit(code, {
      ...inputs.follow(read => {
        write({
          ...read,
          kind: 'late',
          covers: [],
          hits: 0,
        } satisfies NodeTestRecord)
      }),
      required: Object.keys(require.cache),
    })
    if (unit.mode === 'dry') {
      countLate(runtime, null, write)
    }
  })
}
