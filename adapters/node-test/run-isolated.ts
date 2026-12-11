import type { ChildProcess } from 'node:child_process'

import path from 'node:path'

import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type { TestProcessOutcome } from '../shared/types/test-process-outcome'
import type { IsolatedPlan } from '../../types/adapter/isolated-plan'
import type { NodeTestHandle } from './types/node-test-handle'
import type { NodeTestRecord } from './types/node-test-record'
import type { NodeTestUnit } from './types/node-test-unit'

import { collectNodeTestDependencies } from './collect-node-test-dependencies'
import { createSpareProcesses } from '../shared/create-spare-processes'
import { writeSwitchPlan } from '../shared/write-switch-plan'
import { getUnitDeadline } from '../shared/get-unit-deadline'
import { foldLateRecords } from '../shared/fold-late-records'
import { buildIsolatedFacts } from './build-isolated-facts'
import { runTestFile } from '../shared/run-test-file'
import { checkTodoBail } from './check-todo-bail'
import { runInPool } from '../shared/run-in-pool'

/**
 * Executes isolated units, each in a test process of its own with its mutant
 * active from the start, with the session's processes at once but never two
 * units of one test file at once, in plan order per file (`runInPool`), unless
 * the context allows parallel units, when every unit has a key of its own. A
 * unit stops starting tests after a test failed once the mutant was reached,
 * unless its test file reported a todo test or suite in its dry run, since
 * node:test reports todo tests only some time after they ran; tests that failed
 * in the file's dry run of a process that still exited with 0 never count. A
 * unit that stopped for a failure that turned out a todo test, as one that only
 * the mutant made todo, runs again without stopping (`checkTodoBail`). A
 * watchdog stops a unit past its timeout (`getUnitDeadline`). A unit runs in a
 * spare process of its test file when one is ready (`createSpareProcesses`),
 * except right after a unit whose processes outlived it or hung
 * (`TestProcessOutcome.lingering`): the next unit to start, and the next unit
 * of the same test file, start a process of their own then, so what those
 * processes held is free for as long as a process takes to start, as without
 * spares. A unit whose spare ended before it began the unit runs again in a
 * process of its own, as a run again after a todo test does. The spares no unit
 * took stop once the run is over. Every unit with facts (`buildIsolatedFacts`)
 * reports them, with what it read, after its end record too
 * (`foldLateRecords`), once its process reached its end with dependencies it
 * can list (`collectNodeTestDependencies`), to the result and, as it ends, to
 * the context's `onUnitEnd`; a unit without facts is left out of the result,
 * which makes the core plan it once more, and reports only its end.
 *
 * @param handle - Live session.
 * @param plan - Units to run.
 * @returns Facts of the units that have them.
 */
export async function runIsolated(
  handle: NodeTestHandle,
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
  let lingering = { files: new Set<string>(), jobs: 0 }
  let spares = createSpareProcesses(
    handle,
    plan.units.map((unit, index) => ({ key: keys[index]!, file: unit.file })),
  )
  let units: (IsolatedFacts | null)[]
  try {
    units = await runInPool(
      plan.units.map((unit, index) => ({
        run: async (): Promise<IsolatedFacts | null> => {
          let { mutant, limits, file } = unit
          /**
           * Runs the unit's test process and notes whether its processes
           * outlived it.
           *
           * @param bail - Whether it stops starting tests after a failure.
           * @param spare - Spare process of the test file to run in, if any.
           * @returns What the process left behind, what it wrote after its end
           *   record folded into that record (`foldLateRecords`).
           */
          async function run(
            bail: boolean,
            spare?: ChildProcess,
          ): Promise<TestProcessOutcome<NodeTestRecord>> {
            let ran = await runTestFile<NodeTestUnit, NodeTestRecord>(handle, {
              deadline: watch => getUnitDeadline(watch, limits.timeout),
              expected: state.expected.get(file) ?? [],
              ...(spare !== undefined && { spare }),
              hitLimit: limits.hitLimit,
              mode: 'isolated',
              plan: switchPlan,
              mutant,
              bail,
              file,
            })
            ran.records = foldLateRecords(ran.records)
            if (ran.lingering) {
              lingering.files.add(file)
              lingering.jobs += 1
            } else {
              lingering.files.delete(file)
            }
            return ran
          }
          let bail = state.todo.get(file) !== true
          let fresh = lingering.jobs > 0 || lingering.files.has(file)
          lingering.jobs = Math.max(0, lingering.jobs - 1)
          let spare = spares.take(index, fresh) ?? undefined
          let outcome = await run(bail, spare)
          if (
            spare !== undefined &&
            outcome.records.every(record => record.kind !== 'start')
          ) {
            outcome = await run(bail)
          }
          if (checkTodoBail(outcome.records)) {
            outcome = await run(false)
          }
          let facts = buildIsolatedFacts(outcome, {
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
          let dependencies = collectNodeTestDependencies({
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
