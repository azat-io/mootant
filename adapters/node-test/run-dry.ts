import path from 'node:path'

import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { NodeTestHandle } from './types/node-test-handle'
import type { NodeTestRecord } from './types/node-test-record'
import type { NodeTestUnit } from './types/node-test-unit'

import { collectNodeTestDependencies } from './collect-node-test-dependencies'
import { collectSwitchRecords } from '../shared/collect-switch-records'
import { compareCodeUnits } from '../../core/compare-code-units'
import { describeEarlyEnd } from '../shared/describe-early-end'
import { writeSwitchPlan } from '../shared/write-switch-plan'
import { listRequiredEsm } from '../shared/list-required-esm'
import { listLoadedFiles } from '../shared/list-loaded-files'
import { foldLateRecords } from '../shared/fold-late-records'
import { selectDryFiles } from '../shared/select-dry-files'
import { runTestFile } from '../shared/run-test-file'
import { getDryDeadline } from './get-dry-deadline'
import { runInPool } from '../shared/run-in-pool'
import { buildDryFile } from './build-dry-file'

/**
 * Runs test files without a mutant, each in a test process of its own, each
 * test once, with the session's processes at once (`runInPool`), recording the
 * mutant sites every try and every test file evaluated, and what every test
 * file read, after its end record too (`foldLateRecords`). With instrumentation
 * the switched files are checked (`NodeTestHandle.checkTypeScript`) and read
 * again from the context into the session's switch plan; without it the
 * processes switch nothing. Selected files run as given. Otherwise the test
 * files that may load a related file run: every test file whose modules in its
 * last dry run included one, and every test file that never ran, which in the
 * first dry run of a session is all of them (`selectDryFiles`); of those, the
 * files that loaded a related file are reported, and so are those that hung or
 * failed to load, which may have stopped before they loaded one, so a test file
 * that loads none of them cannot fail the run through its tests. A test process
 * that ended before mootant set up its module hooks, which leaves no start
 * record, stops the run instead, and no test file starts after it
 * (`describeEarlyEnd`), whatever file it ran, since mootant saw none of its
 * tests or modules. A watchdog stops a process past the request's budgets
 * (`getDryDeadline`) and reports it in `hung`, with the time it had and where
 * to set `--test-timeout` (`describeBudget`). The modules and the expected
 * failures of every file that ran, and whether it reported a todo test or
 * suite, are kept for later runs. A switched file in the `require` cache of a
 * process whose module hooks run in a thread of their own, never served nor
 * found changed, is reported in `unserved` (`listRequiredEsm`), since only
 * `require()` of an ES module loads it so, unless a module that `NODE_OPTIONS`
 * requires before mootant's preload, as with a legacy loader, did. The end of
 * every test file is reported to the context's `onUnitEnd`.
 *
 * @param handle - Live session.
 * @param request - Test files or related files, budgets and whether to serve
 *   switched texts.
 * @returns Tests with their tries, test files and the switched files served and
 *   found changed.
 * @throws {Error} When the request asks for every test twice in a row, when
 *   mootant cannot switch a switched TypeScript file (`checkTypeScript`), or
 *   when a test process ended before mootant set up its module hooks.
 */
export async function runDry(
  handle: NodeTestHandle,
  request: DryRunRequest,
): Promise<DryRunResult> {
  if (request.repeat) {
    throw new Error(
      'The node-test adapter runs each test once; it cannot try tests twice in a row.',
    )
  }
  let { context, state } = handle
  let plan = writeDryPlan(handle, request.instrumented)
  let related = new Set(request.related)
  /**
   * Tells whether modules include a related file.
   *
   * @param modules - Absolute paths of modules.
   * @returns Whether one of them is related.
   */
  function relates(modules: Set<string>): boolean {
    return [...related].some(file => modules.has(file))
  }
  let files = selectDryFiles(request, handle.files, state.modules)
  let outcomes = await runInPool(
    files.map(file => ({
      run: async () => {
        let outcome = await runTestFile<NodeTestUnit, NodeTestRecord>(handle, {
          deadline: watch =>
            getDryDeadline(watch, request.timeouts, handle.testTimeout),
          hitLimit: null,
          expected: [],
          mutant: null,
          mode: 'dry',
          bail: false,
          plan,
          file,
        })
        outcome.records = foldLateRecords(outcome.records)
        context.onUnitEnd?.()
        if (outcome.records.every(record => record.kind !== 'start')) {
          throw new Error(
            describeEarlyEnd(outcome, {
              limit: request.timeouts.file + handle.testTimeout,
              display: path.relative(context.root, file),
            }),
          )
        }
        return outcome
      },
      key: file,
    })),
    handle.workers,
  )
  let result: DryRunResult = {
    mismatched: [],
    outside: [],
    served: [],
    files: [],
    tests: [],
    hung: [],
  }
  let found = {
    mismatched: new Set<string>(),
    required: new Set<string>(),
    served: new Set<string>(),
  }
  let switched = new Set(context.files.map(entry => entry.file))
  let cache = { tsconfigs: new Map(), packages: new Map(), paths: new Map() }
  for (let [index, outcome] of outcomes.entries()) {
    let file = files[index]!
    let modules = listLoadedFiles(outcome.records)
    state.modules.set(file, modules)
    let report = buildDryFile(outcome, { root: context.root, file })
    state.expected.set(file, report.expected)
    state.todo.set(
      file,
      outcome.records.some(record => record.kind === 'todo'),
    )
    if (
      request.files === null &&
      !report.hung &&
      !report.entry.loadFailed &&
      !relates(modules)
    ) {
      continue
    }
    collectSwitchRecords(outcome.records, switched, found)
    report.entry.dependencies = collectNodeTestDependencies({
      records: outcome.records,
      preload: handle.preload,
      tsx: handle.tsx,
      cache,
      file,
    })
    result.files.push(report.entry)
    result.tests.push(...report.tests)
    if (report.hung !== null) {
      let budget =
        report.hung.name === null ?
          request.timeouts.file
        : request.timeouts.test
      result.hung.push({
        ...report.hung,
        budget: describeBudget(budget, handle.testTimeout),
        file,
      })
    }
  }
  let { mismatched, served } = found
  result.files.sort((left, right) => compareCodeUnits(left.file, right.file))
  result.tests = result.tests.toSorted((left, right) =>
    compareCodeUnits(left.file, right.file),
  )
  result.served = [...served].toSorted(compareCodeUnits)
  result.mismatched = [...mismatched].toSorted(compareCodeUnits)
  result.unserved = listRequiredEsm(found)
  return result
}

/**
 * Writes the switch plan of a dry run: with instrumentation, checks the
 * switched files (`NodeTestHandle.checkTypeScript`) and writes them from the
 * context into the session's switch plan (`NodeTestState.plan`); without it, a
 * plan that switches nothing, which the session does not keep.
 *
 * @param handle - Live session.
 * @param instrumented - Whether the run serves switched texts.
 * @returns Absolute path of the plan's `plan.json`.
 * @throws {Error} When mootant cannot switch a switched TypeScript file
 *   (`checkTypeScript`).
 */
function writeDryPlan(handle: NodeTestHandle, instrumented: boolean): string {
  let { context, state } = handle
  if (!instrumented) {
    return writeSwitchPlan(path.join(context.workDirectory, 'plain'), [])
  }
  let problem = handle.checkTypeScript(context.files.map(entry => entry.file))
  if (problem !== null) {
    throw new Error(problem)
  }
  let plan = writeSwitchPlan(
    path.join(context.workDirectory, 'switched'),
    context.files,
  )
  state.plan = plan
  return plan
}

/**
 * Names the time a test process of a dry run had before the watchdog stopped it
 * (`getDryDeadline`), as the end of a sentence (`DryRunResult.hung`), and where
 * to give tests more: the budget grows by `--test-timeout`, but not by the
 * timeout option of tests, suites and hooks, which mootant cannot see.
 *
 * @param budget - Milliseconds of the request's budget that applied.
 * @param testTimeout - Milliseconds of `--test-timeout`, or 0 without it.
 * @returns The time and where to set `--test-timeout`, after a semicolon.
 */
function describeBudget(budget: number, testTimeout: number): string {
  let time = `${budget / 1000} s`
  let verb = 'set'
  if (testTimeout > 0) {
    time += ` plus the --test-timeout of ${testTimeout / 1000} s`
    verb = 'raise'
  }
  return `${time}, not counting the timeout option of tests, suites and hooks; if they need longer, ${verb} --test-timeout in a node --test or tsx --test command or in nodeTestAdapter({ execArgv }), or --timeout in a borp command`
}
