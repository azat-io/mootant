import * as moduleApi from 'node:module'
import { realpathSync } from 'node:fs'
import path from 'node:path'

import type { MutantRuntime } from '../../../types/adapter/mutant-runtime'
import type { ProcessUnit } from '../types/process-unit'
import type { UnitRecord } from '../types/unit-record'
import type { SafeClock } from '../types/safe-clock'

import { installMutantRuntime } from '../../../core/runtime/install-mutant-runtime'
import { installMarkerReceivers } from './install-marker-receivers'
import { createSourceSwitcher } from './create-source-switcher'
import { enableCompileCache } from '../enable-compile-cache'
import { installModuleHooks } from './install-module-hooks'
import { createRecordWriter } from './create-record-writer'
import { createFileRecorder } from './create-file-recorder'
import { trackSpawners } from '../track-spawners'

/**
 * What the start of a unit set up in its test process.
 */
interface StartedUnit {
  /**
   * Appends a record to the out file of the unit.
   */
  write(record: object): void

  /**
   * Mutant runtime of the process, which the adapter sets up for the unit.
   */
  runtime: MutantRuntime

  /**
   * Time the unit started, from the clock, once the process had its unit, so
   * the wait of a spare process does not count.
   */
  started: number
}

/**
 * Starts the unit of a test process. The adapter's preload calls it after it
 * captured the clock (`captureClock`) and read the unit, which the process may
 * wait for (`readUnit`), so the adapter can act on the unit first. It notes the
 * time, then turns the compile cache on (`enableCompileCache`), which Node
 * writes as the process exits, and opens the writer of the unit's records. It
 * points `BABEL_CACHE_PATH` at `babel.json` in the directory of the unit's
 * switch plan, which no process the tests start gets (`trackSpawners`):
 * `@babel/register` serves a cached compile by the file's name and time, so the
 * user's cache would hand back the original's compile, and writing a plan
 * empties its directory, so each plan's cache starts empty. It then installs
 * the mutant runtime and the receivers of the calls that switched texts and
 * mootant's reporter make, installs the module hooks that switch modules, with
 * the main script of the process (`process.argv[1]`) as the test file when the
 * adapter receives the end of its evaluation (`loaded`) and the hooks module
 * next to this one for `register()`, and notes the start. Recording what the
 * code reads (`trackInputs`) is a call of its own, which the adapter makes
 * after this one, so that it can load modules of its own in between.
 *
 * @param clock - Timer functions of the process, captured as the preload
 *   started.
 * @param unit - What the process runs, as `readUnit` gave it.
 * @param receivers - The adapter's receivers of the records of mootant's
 *   reporter and of the end of the test file's evaluation, if it has them; only
 *   test code calls them, after the preload.
 * @returns What it set up.
 */
export function startUnit(
  clock: SafeClock,
  unit: ProcessUnit,
  receivers: Omit<Parameters<typeof installMarkerReceivers>[0], 'served'>,
): StartedUnit {
  let time = Date.now()
  let started = clock.now()
  enableCompileCache(moduleApi, unit.directory)
  let write = createRecordWriter(unit.out)
  trackSpawners(process.env, null, {
    BABEL_CACHE_PATH: path.join(path.dirname(unit.plan), 'babel.json'),
  })
  let runtime = installMutantRuntime()
  let main =
    receivers.loaded === undefined ? undefined : realpathSync(process.argv[1]!)
  installMarkerReceivers({
    ...receivers,
    served: createFileRecorder(write, 'served'),
  })
  let name = `hooks${path.extname(import.meta.url)}`
  let hooks = installModuleHooks(moduleApi, {
    switcher: createSourceSwitcher({ plan: unit.plan, write, main }),
    data: { plan: unit.plan, out: unit.out, main },
    record: createFileRecorder(write, 'load'),
    prototype: moduleApi.Module.prototype,
    hooks: new URL(name, import.meta.url),
    commonjs: unit.commonjs,
  })
  write({
    node: process.version,
    pid: process.pid,
    kind: 'start',
    hooks,
    time,
  } satisfies UnitRecord)
  return { runtime, started, write }
}
