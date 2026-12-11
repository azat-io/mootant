import type { ChildProcess } from 'node:child_process'

import path from 'node:path'

import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type {
  IsolatedUnit,
  IsolatedPlan,
} from '../../types/adapter/isolated-plan'
import type { TestProcessOutcome } from '../shared/types/test-process-outcome'
import type { MochaTimedRecord } from './types/mocha-timed-record'
import type { MochaHandle } from './types/mocha-handle'
import type { MochaUnit } from './types/mocha-unit'

import { collectMochaDependencies } from './collect-mocha-dependencies'
import { createSpareProcesses } from '../shared/create-spare-processes'
import { writeSwitchPlan } from '../shared/write-switch-plan'
import { getUnitDeadline } from '../shared/get-unit-deadline'
import { foldLateRecords } from '../shared/fold-late-records'
import { buildIsolatedFacts } from './build-isolated-facts'
import { runTestFile } from '../shared/run-test-file'
import { runInPool } from '../shared/run-in-pool'
import { END_GRACE } from './end-grace'

/**
 * Test files whose last unit's processes outlived it or hung, and how many
 * units still to start must start a process of their own for that.
 */
interface Lingering {
  /**
   * Absolute paths of the test files whose next unit starts a process of its
   * own.
   */
  files: Set<string>

  /**
   * Units still to start that start a process of their own.
   */
  jobs: number
}

/**
 * Executes isolated units, each in a Mocha process of its own with its mutant
 * active from the start, with its hit limit and its own bail: Mocha's run stops
 * before its next test once a test or hook failed after the mutant was reached.
 * The units run with the session's processes at once but never two units of one
 * test file at once, in plan order per file (`runInPool`), unless the context
 * allows parallel units, when every unit has a key of its own. The switched
 * files come from the plan of the session's instrumented dry run, else from one
 * written now. A unit runs in a spare process of its test file when one is
 * ready (`createSpareProcesses`), with none when the session allows none,
 * except right after a unit whose processes outlived it or hung
 * (`TestProcessOutcome.lingering`): the next unit to start, and the next unit
 * of the same test file, start a process of their own then, so what those
 * processes held is free for as long as a process takes to start, as without
 * spares. A unit whose spare ended before it began the unit runs again in a
 * process of its own. The spares no unit took stop once the run is over, also
 * after an error. A watchdog stops a unit past its timeout (`getUnitDeadline`),
 * or once Mocha's `done` wrote its end record, `END_GRACE` after that write, as
 * open handles keep a plain run alive after its end. Every unit with facts
 * (`buildIsolatedFacts`) reports them, with what it read, after its end record
 * too (`foldLateRecords`), once its process reached its end with dependencies
 * it can list (`collectMochaDependencies`), to the result and, as it ends, to
 * the context's `onUnitEnd`; a unit without facts is left out of the result,
 * which makes the core plan it once more, and reports only its end.
 *
 * @param handle - Live session.
 * @param plan - Units to run.
 * @returns Facts of the units that have them.
 */
export async function runIsolated(
  handle: MochaHandle,
  plan: IsolatedPlan,
): Promise<IsolatedResult> {
  let { context, state } = handle
  let switchPlan =
    state.plan ??
    writeSwitchPlan(path.join(context.workDirectory, 'switched'), context.files)
  state.plan = switchPlan
  let cache = { tsconfigs: new Map(), packages: new Map(), paths: new Map() }
  let keys = plan.units.map((unit, index) =>
    context.parallelUnits === true ? String(index) : unit.file,
  )
  let lingering: Lingering = { files: new Set(), jobs: 0 }
  let spares = createSpareProcesses(
    handle,
    plan.units.map((unit, index) => ({ key: keys[index]!, file: unit.file })),
  )
  let units: (IsolatedFacts | null)[]
  try {
    units = await runInPool(
      plan.units.map((unit, index) => ({
        run: async (): Promise<IsolatedFacts | null> => {
          let { mutant, file } = unit
          let fresh = lingering.jobs > 0 || lingering.files.has(file)
          lingering.jobs = Math.max(0, lingering.jobs - 1)
          let spare = spares.take(index, fresh) ?? undefined
          let input = { plan: switchPlan, lingering, unit }
          let outcome = await runUnit(handle, { ...input, spare })
          if (
            spare !== undefined &&
            outcome.records.every(record => record.kind !== 'start')
          ) {
            spare = undefined
            outcome = await runUnit(handle, input)
          }
          let facts = buildIsolatedFacts(outcome, {
            spare: spare !== undefined,
            root: context.root,
            unit: index,
            mutant,
            file,
          })
          if (facts === null) {
            context.onUnitEnd?.({ unit: index })
            return null
          }
          let end = outcome.records.find(record => record.kind === 'end')
          let dependencies = collectMochaDependencies({
            reporter: handle.reporter,
            records: outcome.records,
            preload: handle.preload,
            tsx: handle.tsx,
            cache,
            file,
          })
          facts.inputs =
            end === undefined || dependencies === null ?
              null
            : { environment: end.environment, dependencies }
          context.onUnitEnd?.({ unit: index, facts })
          return facts
        },
        key: keys[index]!,
      })),
      handle.workers,
    )
  } finally {
    spares.stop()
  }
  return { units: units.flatMap(facts => facts ?? []) }
}

/**
 * Runs the test process of an isolated unit (`runTestFile`): Mocha's command
 * line with the `--file` files and the unit's test file, its mutant, its hit
 * limit and its own bail, in a spare process if one is given. Its watchdog
 * stops it past the unit's timeout (`getUnitDeadline`), or `END_GRACE` after
 * Mocha's `done` wrote the end record, and what the process wrote after the end
 * record is folded into it (`foldLateRecords`). Whether the process outlived it
 * or hung is noted for the units that start next.
 *
 * @param handle - Live session.
 * @param input - Unit, switch plan, what earlier units left running and a spare
 *   process, if any.
 * @param input.lingering - Test files and units that must start a process of
 *   their own, updated in place.
 * @param input.plan - Absolute path of the switch plan.
 * @param input.unit - Unit of the plan.
 * @param input.spare - Spare process of the test file to run in, if any.
 * @returns What the process left behind, the end record folded.
 */
async function runUnit(
  handle: MochaHandle,
  input: {
    lingering: Lingering
    spare?: ChildProcess
    unit: IsolatedUnit
    plan: string
  },
): Promise<TestProcessOutcome<MochaTimedRecord>> {
  let { lingering, spare, unit, plan } = input
  let { mutant, limits, file } = unit
  let outcome = await runTestFile<MochaUnit, MochaTimedRecord>(handle, {
    deadline: watch => {
      let end = watch.records.find(record => record.kind === 'end')
      return end?.via === 'done' ?
          end.time + END_GRACE
        : getUnitDeadline(watch, limits.timeout)
    },
    ...(spare !== undefined && { spare }),
    mocha: handle.mocha.modules.mocha,
    setup: handle.inspect.setup,
    hitLimit: limits.hitLimit,
    mode: 'isolated',
    bail: true,
    mutant,
    plan,
    file,
  })
  outcome.records = foldLateRecords(outcome.records)
  if (outcome.lingering) {
    lingering.files.add(file)
    lingering.jobs += 1
  } else {
    lingering.files.delete(file)
  }
  return outcome
}
