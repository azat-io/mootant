import { createRequire, Module } from 'node:module'
import { isMainThread } from 'node:worker_threads'

import type { MochaInspectUnit } from '../types/mocha-inspect-unit'
import type { MochaRecord } from '../types/mocha-record'
import type { MochaClass } from '../types/mocha-class'
import type { MochaUnit } from '../types/mocha-unit'

import { createRecordWriter } from '../../shared/preload/create-record-writer'
import { createMochaReporter } from './create-mocha-reporter'
import { startUnit } from '../../shared/preload/start-unit'
import { captureClock } from '../../shared/capture-clock'
import { readUnit } from '../../shared/preload/read-unit'
import { createMochaEnding } from './create-mocha-ending'
import { trackInputs } from '../../shared/track-inputs'
import { inspectOptions } from './inspect-options'
import { skipCliReads } from './skip-cli-reads'
import { watchRuntime } from './watch-runtime'
import { patchMocha } from './patch-mocha'

/**
 * Variables whose reads a unit does not record: Mocha's options and the colors
 * of the reporters, which the session's settings hold, and where Babel keeps
 * its cache of compiles.
 */
const MOCHA_VARIABLES = [
  'MOCHA_OPTIONS',
  'MOCHA_COLORS',
  'FORCE_COLOR',
  'BABEL_CACHE_PATH',
]

/**
 * `Date.now` as the preload loads, which test code that fakes the time, such as
 * with `sinon.useFakeTimers()`, does not reach.
 */
let { now } = Date

/**
 * Preload of mootant's Mocha processes, placed in a unit before the modules the
 * project loads first, as node:test's preload is, and run in the inspect as the
 * main module, after the modules of the project's Node flags and of
 * `NODE_OPTIONS`, as `bin/mocha.js` runs after them. It captures the clock
 * (`captureClock`), then reads the unit, which the process may wait for
 * (`readUnit`). In the process of the inspect it writes what Mocha's own
 * modules read of the run (`inspectOptions`) to the unit's out file and ends
 * the process. In the process of a unit it starts the unit (`startUnit`), which
 * installs the mutant runtime and the module hooks, then sets the runtime up:
 * the unit's mutant and hit limit, in a dry run a set for the sites evaluated
 * outside tries, and the watcher of its evaluations (`watchRuntime`). It
 * requires the project's Mocha by the real path the unit names and wraps the
 * methods that load test files and run global fixtures (`patchMocha`) before it
 * starts recording what the code reads (`trackInputs`), since Mocha's `debug`
 * lists every environment variable as it loads, and it leaves out the reads
 * Mocha's command line makes of the variables that differ from one terminal or
 * shell to another as it starts (`skipCliReads`). Then it puts mootant's
 * reporter class, made from that Mocha's base of reporters
 * (`createMochaReporter`), on a global symbol, where the reporter module that
 * Mocha is told to load reads it. Last come the listeners of uncaught errors,
 * which change nothing Mocha or Node does, and of the exit, which write records
 * of their own (`createMochaEnding`); after the end record, what the code reads
 * for the first time, and in a dry run what it evaluates, is written as it
 * comes. Each record of a kind of Mocha's own, and each `late` one, has the
 * time of its write. In any other process or thread that loads it, such as one
 * the test code forked, it does nothing more.
 */
let clock = captureClock()
let unit = readUnit(process, isMainThread) as
  MochaInspectUnit | MochaUnit | null
if (unit?.mode === 'inspect') {
  createRecordWriter(unit.out)(inspectOptions(unit, process.argv.slice(2)))
  process.exit(0)
}
if (unit !== null) {
  let session = startUnit(clock, unit, {})
  let { runtime } = session

  /**
   * Appends a record of the unit with the time of the write.
   *
   * @param record - Record of a kind of Mocha's own.
   */
  function write(record: MochaRecord): void {
    session.write({ ...record, time: now() })
  }

  let covers = unit.mode === 'dry' ? new Set<string>() : null
  runtime.active = unit.mutant
  runtime.hitLimit = unit.hitLimit ?? Infinity
  runtime.coverage = covers
  watchRuntime(runtime, write)
  let require = createRequire(import.meta.url)
  let mocha = require(unit.mocha) as MochaClass
  patchMocha(mocha, unit, write)
  let inputs = trackInputs(
    { directory: unit.directory, root: unit.root },
    { ignored: MOCHA_VARIABLES },
  )
  skipCliReads({
    prototype: Module.prototype,
    skipped: inputs.skipped,
    mocha: unit.mocha,
  })
  let ending = createMochaEnding({ runtime, covers, inputs, write })
  Reflect.set(globalThis, Symbol.for('mootant.mocha'), {
    Reporter: createMochaReporter({
      now: clock.now,
      runtime,
      ending,
      mocha,
      write,
      unit,
    }),
  })
  process.on('uncaughtExceptionMonitor', error => {
    ending.uncaught(error)
  })
  process.on('exit', () => {
    ending.end('exit')
  })
}
