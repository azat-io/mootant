import path from 'node:path'

import type { TestProcessOutcome } from '../shared/types/test-process-outcome'
import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { MochaTimedRecord } from './types/mocha-timed-record'
import type { MochaHandle } from './types/mocha-handle'
import type { MochaUnit } from './types/mocha-unit'

import { collectMochaDependencies } from './collect-mocha-dependencies'
import { collectSwitchRecords } from '../shared/collect-switch-records'
import { getDisplayPath } from '../../core/run/get-display-path'
import { compareCodeUnits } from '../../core/compare-code-units'
import { describeEarlyEnd } from '../shared/describe-early-end'
import { writeSwitchPlan } from '../shared/write-switch-plan'
import { listRequiredEsm } from '../shared/list-required-esm'
import { listLoadedFiles } from '../shared/list-loaded-files'
import { foldLateRecords } from '../shared/fold-late-records'
import { selectDryFiles } from '../shared/select-dry-files'
import { findWholeRunFiles } from './find-whole-run-files'
import { runTestFile } from '../shared/run-test-file'
import { getDryDeadline } from './get-dry-deadline'
import { runInPool } from '../shared/run-in-pool'
import { buildDryFile } from './build-dry-file'
import { KEPT_OUTPUT } from './kept-output'

/**
 * Runs test files without a mutant, each in a test process of its own
 * (`runUnit`), each test once, with the session's processes at once
 * (`runInPool`), units of one test file one after another unless units run in
 * parallel, recording the mutant sites every try and every test file evaluated,
 * after Mocha's end too (`foldLateRecords`). With instrumentation the switched
 * files are written from the context into the session's switch plan; without it
 * the processes switch nothing. Selected files run as given. Otherwise the test
 * files that may load a related file run: every test file whose modules in its
 * last dry run included one, and every test file of the inspect that never ran,
 * which in the first dry run of a session is all of them (`selectDryFiles`); of
 * those, the files that loaded a related file are reported, and so are those
 * that failed outside their tests or hung, which may have stopped before they
 * loaded one, so a test file that ran to its end without loading one cannot
 * fail the run. A watchdog stops a process past the request's budgets
 * (`getDryDeadline`) and reports it in `hung`, with the time it had and how to
 * give it more (`describeBudget`). The modules of every file that ran are kept
 * for later runs, and so is what an instrumented run reported of each file. A
 * switched file in the `require` cache of a process whose module hooks run in a
 * thread of their own, never served nor found changed, is reported in
 * `unserved` (`listRequiredEsm`). For a global teardown that failed in the unit
 * of a reported file, the session keeps an error, once per message, naming the
 * file, which closing the session gives. When files fail without switched files
 * as they failed with them, the project's whole suite runs once, and the files
 * that pass there stop the run (`findWholeRunFiles`).
 *
 * @param handle - Live session.
 * @param request - Test files or related files, budgets and whether to serve
 *   switched texts.
 * @returns Tests with their tries, test files and the switched files served,
 *   found changed and loaded past the module hooks.
 * @throws {Error} When the request asks for every test twice in a row, when a
 *   test process ended before mootant set up its module hooks, or when test
 *   files that fail without switched files pass in the project's whole run.
 */
export async function runDry(
  handle: MochaHandle,
  request: DryRunRequest,
): Promise<DryRunResult> {
  if (request.repeat) {
    throw new Error(
      'The mocha adapter runs each test once; it cannot try tests twice in a row.',
    )
  }
  let { context, state } = handle
  let plan =
    request.instrumented ?
      writeSwitchPlan(
        path.join(context.workDirectory, 'switched'),
        context.files,
      )
    : writeSwitchPlan(path.join(context.workDirectory, 'plain'), [])
  if (request.instrumented) {
    state.plan = plan
  }
  let files = selectDryFiles(request, handle.inspect.files, state.modules)
  let units = await runInPool(
    files.map((file, index) => ({
      key: context.parallelUnits === true ? String(index) : file,
      run: () => runUnit(handle, { request, plan, file }),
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
  for (let [index, { outcome, report }] of units.entries()) {
    let file = files[index]!
    let modules = listLoadedFiles(outcome.records)
    state.modules.set(file, modules)
    if (
      request.files === null &&
      report.hung === null &&
      !report.entry.loadFailed &&
      request.related.every(related => !modules.has(related))
    ) {
      continue
    }
    collectSwitchRecords(outcome.records, switched, found)
    for (let record of outcome.records) {
      if (
        record.kind === 'fixture' &&
        record.type === 'teardown' &&
        record.message !== null &&
        !state.teardownErrors.has(record.message)
      ) {
        state.teardownErrors.set(record.message, {
          message: `Mocha's global teardown failed in the run of ${getDisplayPath(file, context.root)}: ${record.message}`,
          code: 'teardown-failed',
          severity: 'error',
          column: null,
          file: null,
          line: null,
        })
      }
    }
    report.entry.dependencies = collectMochaDependencies({
      reporter: handle.reporter,
      records: outcome.records,
      preload: handle.preload,
      tsx: handle.tsx,
      cache,
      file,
    })
    if (request.instrumented) {
      state.instrumented.set(file, { tests: report.tests, entry: report.entry })
    }
    result.files.push(report.entry)
    result.tests.push(...report.tests)
    if (report.hung !== null) {
      result.hung.push({
        ...report.hung,
        budget: describeBudget(report.hung.name, {
          mocha: handle.inspect.timeouts,
          timeouts: request.timeouts,
        }),
        file,
      })
    }
  }
  let { mismatched, served } = found
  result.files = result.files.toSorted((left, right) =>
    compareCodeUnits(left.file, right.file),
  )
  result.tests = result.tests.toSorted((left, right) =>
    compareCodeUnits(left.file, right.file),
  )
  result.served = [...served].toSorted(compareCodeUnits)
  result.mismatched = [...mismatched].toSorted(compareCodeUnits)
  result.unserved = listRequiredEsm(found)
  await findWholeRunFiles(handle, { request, result, plan })
  return result
}

/**
 * Runs the dry unit of a test file in a test process of its own
 * (`runTestFile`): Mocha's command line with the `--file` files and the test
 * file, no mutant, no hit limit and no bail, and reads its report
 * (`buildDryFile`) once what the process wrote after the end record is folded
 * into it (`foldLateRecords`). What the process prints goes to the context's
 * `onOutput` with the test file, and its end is kept for the error of an exit
 * before its run. The end of the unit is reported to the context's `onUnitEnd`.
 * A process that ended before mootant set up its module hooks, which leaves no
 * start record, stops the run (`describeEarlyEnd`), whatever file it ran, since
 * mootant saw none of its tests or modules.
 *
 * @param handle - Live session.
 * @param input - Request, switch plan and test file of the unit.
 * @param input.request - The dry run's request.
 * @param input.plan - Absolute path of the switch plan.
 * @param input.file - Absolute path of the test file.
 * @returns What the process left behind, the end record folded, and the report
 *   of the test file.
 * @throws {Error} When the process ended before mootant set up its module
 *   hooks.
 */
async function runUnit(
  handle: MochaHandle,
  input: { request: DryRunRequest; plan: string; file: string },
): Promise<{
  outcome: TestProcessOutcome<MochaTimedRecord>
  report: ReturnType<typeof buildDryFile>
}> {
  let { request, plan, file } = input
  let { context } = handle
  let output = ''
  let outcome = await runTestFile<MochaUnit, MochaTimedRecord>(
    {
      ...handle,
      context: {
        ...context,
        onOutput: text => {
          output = (output + text).slice(-KEPT_OUTPUT)
          context.onOutput?.(text, file)
        },
      },
    },
    {
      deadline: watch => getDryDeadline(watch, request.timeouts),
      mocha: handle.mocha.modules.mocha,
      setup: handle.inspect.setup,
      hitLimit: null,
      mutant: null,
      mode: 'dry',
      bail: false,
      plan,
      file,
    },
  )
  outcome.records = foldLateRecords(outcome.records)
  context.onUnitEnd?.()
  if (outcome.records.every(record => record.kind !== 'start')) {
    throw new Error(
      describeEarlyEnd(outcome, {
        display: path.relative(context.root, file),
        limit: request.timeouts.file,
      }),
    )
  }
  return {
    report: buildDryFile(outcome, { root: context.root, output, file }),
    outcome,
  }
}

/**
 * Names the time a test process of a dry run had before the watchdog stopped it
 * (`getDryDeadline`), as the end of a sentence (`DryRunResult.hung`), and how
 * to give tests more: the budget grows by the Mocha timeout of each test and
 * hook as it starts, but not by one that their bodies set, and `--timeout`
 * gives nothing to a test whose describe sets its timeout, nor once `--inspect`
 * turned Mocha's timeouts off.
 *
 * @param name - Full name of the test that ran, or null outside tests.
 * @param budgets - Budgets of the dry run and whether Mocha's timeouts apply.
 * @param budgets.timeouts - Budgets of the dry run (`DryRunRequest.timeouts`).
 * @param budgets.mocha - Whether Mocha's timeouts apply in the units, which
 *   `--inspect` turns off (`MochaInspectRecord.timeouts`).
 * @returns The time and how to give more, after a semicolon.
 */
function describeBudget(
  name: string | null,
  budgets: { timeouts: { test: number; file: number }; mocha: boolean },
): string {
  let { timeouts } = budgets
  let time =
    name === null ?
      `${timeouts.file / 1000} s plus the Mocha timeout of each suite hook as it started`
    : `${timeouts.test / 1000} s plus the Mocha timeout of the test and of each of its hooks as they started`
  let fix =
    budgets.mocha ?
      'set a larger this.timeout() in their describe, or raise --timeout where no describe sets one'
    : "set a larger this.timeout() in their describe, since --inspect turns Mocha's timeouts off"
  return `${time}, not counting a this.timeout() inside their bodies; if they need longer, ${fix}`
}
