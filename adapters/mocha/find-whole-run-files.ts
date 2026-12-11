import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { MochaTimedRecord } from './types/mocha-timed-record'
import type { DryFile } from '../../types/adapter/dry-file'
import type { DryTest } from '../../types/adapter/dry-test'
import type { MochaHandle } from './types/mocha-handle'
import type { MochaUnit } from './types/mocha-unit'

import { getDisplayPath } from '../../core/run/get-display-path'
import { compareCodeUnits } from '../../core/compare-code-units'
import { runTestFile } from '../shared/run-test-file'
import { getDryDeadline } from './get-dry-deadline'
import { getTestId } from '../shared/get-test-id'

/**
 * Runs the project's whole suite once after a dry run without switched files,
 * the core's run of the test files that failed with them, when some file failed
 * there in a way the core counts as real against the session's latest
 * instrumented result of that file (`failsReally`), since the run then stops. A
 * dry run that reported a hang is left alone, as the core stops on the hang
 * before it looks at failures. The whole run is one test process of Mocha's own
 * file list, the `--file` files and every spec file it collects, with the plain
 * switch plan and mootant's reporter, under the dry run's deadline
 * (`getDryDeadline`), and an interrupt of the run stops it as it stops every
 * unit. A file that failed passes there when the whole run loaded it and passed
 * every test of its own run, but those that skipped themselves alone without
 * failing (`passesThere`). Only a whole run that Mocha's `done` ended counts:
 * one that hung or exited before passes no file. When no file passes, the dry
 * run's result stands as it is, and the core stops with its failures.
 *
 * @param handle - Live session.
 * @param input - The dry run without switched files and its result.
 * @param input.request - Request of the dry run.
 * @param input.result - What the dry run reported.
 * @param input.plan - Absolute path of the switch plan without switched files.
 * @throws {Error} When files that failed alone pass in the whole run, naming
 *   them, with the two causes and what to do about each.
 * @throws The reason of the context's signal once it aborted before the whole
 *   run started.
 */
export async function findWholeRunFiles(
  handle: MochaHandle,
  input: { request: DryRunRequest; result: DryRunResult; plan: string },
): Promise<void> {
  let { request, result, plan } = input
  if (request.instrumented || result.hung.length > 0) {
    return
  }
  let failed = result.files.filter(entry =>
    failsReally(entry, result.tests, handle.state.instrumented.get(entry.file)),
  )
  if (failed.length === 0) {
    return
  }
  let { records } = await runTestFile<MochaUnit, MochaTimedRecord>(handle, {
    deadline: watch => getDryDeadline(watch, request.timeouts),
    mocha: handle.mocha.modules.mocha,
    setup: handle.inspect.setup,
    hitLimit: null,
    mutant: null,
    mode: 'dry',
    bail: false,
    file: null,
    plan,
  })
  if (records.every(record => record.kind !== 'end' || record.via !== 'done')) {
    return
  }
  let { root } = handle.context
  let files = failed
    .filter(entry => passesThere(entry, { tests: result.tests, records, root }))
    .map(entry => getDisplayPath(entry.file, root))
    .toSorted(compareCodeUnits)
  if (files.length === 0) {
    return
  }
  if (files.length === 1) {
    throw new Error(
      `${files[0]!} fails when Mocha runs it alone, as mootant does, but passes in the project's whole run. Either it needs another test file, or root-level hooks or globals that another file installs: load what it needs with --file in the mocha adapter's command, or make it pass alone. Or it shares a port, a path or global fixtures with files that run at the same time: set --concurrency 1.`,
    )
  }
  throw new Error(
    `${files.slice(0, -1).join(', ')} and ${files.at(-1)!} fail when Mocha runs each file alone, as mootant does, but pass in the project's whole run. Either they need another test file, its root-level hooks or globals it installs: load what they need with --file in the mocha adapter's command, or make each file pass alone. Or they share a port, a path or global fixtures with files that run at the same time: set --concurrency 1.`,
  )
}

/**
 * Tells whether a test file that failed alone passes in the project's whole
 * run: the whole run loaded it, and every test of its own run passed there, not
 * skipped, but one that skipped itself alone without failing, which asks
 * nothing of the whole run. A file that failed outside its tests alone also
 * needs a test of its own passing there, and a whole run where no suite hook
 * failed and no error came before Mocha's run started, since their records name
 * no file. The whole run counts the occurrences of a name over every file it
 * loads, so each try of the file there takes the id it has alone: its name with
 * the count of the earlier tries of the file with that name, in the order of
 * their occurrences, skipped ones included, as a run of the file alone counts
 * them. A later try of a test replaces an earlier one, as Mocha's late failure
 * of a test writes its try again.
 *
 * @param entry - The test file as its own run saw it.
 * @param input - Its own run and the whole run.
 * @param input.tests - Tests of the dry run of its own run.
 * @param input.records - Records of the whole run.
 * @param input.root - Project root the test ids are relative to.
 * @returns True when the file passes in the whole run.
 */
function passesThere(
  entry: DryFile,
  input: {
    records: readonly MochaTimedRecord[]
    tests: readonly DryTest[]
    root: string
  },
): boolean {
  let { records, tests, root } = input
  let tries = new Map<string, Extract<MochaTimedRecord, { kind: 'try' }>>()
  for (let record of records) {
    if (record.kind === 'try' && record.file === entry.file) {
      tries.set(`${record.occurrence} ${record.name}`, record)
    }
  }
  let ordered = [...tries.values()].toSorted(
    (left, right) => left.occurrence - right.occurrence,
  )
  let counts = new Map<string, number>()
  let passed = new Set<string>()
  for (let record of ordered) {
    let { name } = record
    let occurrence = counts.get(name) ?? 0
    counts.set(name, occurrence + 1)
    if (!record.failed && !record.skipped) {
      passed.add(getTestId(root, entry.file, { occurrence, name }))
    }
  }
  return (
    records.some(
      record => record.kind === 'spec' && record.file === entry.file,
    ) &&
    tests.every(
      test =>
        test.file !== entry.file ||
        passed.has(test.id) ||
        (test.tries[0]!.skipped && !test.tries[0]!.failed),
    ) &&
    (!entry.loadFailed ||
      (passed.size > 0 &&
        records.every(
          record =>
            record.kind !== 'hook' &&
            (record.kind !== 'uncaught' ||
              (record.state !== 'none' && record.state !== 'idle')),
        )))
  )
}

/**
 * Tells whether a test file failed in a dry run without switched files in a way
 * the core counts as real, comparing it with the latest instrumented result of
 * the file, as the core compares its run without switched files with its
 * instrumented one: a test failed in both, or failed here after its file failed
 * outside its tests there, where the test never ran; or the file failed outside
 * its tests here, and failed there too. A test that passed there and fails only
 * here is a flake, as the core leaves it, and so is a file that passed there.
 *
 * @param entry - The test file as the dry run without switched files saw it.
 * @param tests - Tests of that dry run.
 * @param before - What the latest instrumented dry run reported of the file, or
 *   undefined when none did.
 * @returns True when the failure is real.
 */
function failsReally(
  entry: DryFile,
  tests: readonly DryTest[],
  before: { tests: DryTest[]; entry: DryFile } | undefined,
): boolean {
  let failing = new Set(
    before?.tests.flatMap(test => (test.tries[0]!.failed ? [test.id] : [])),
  )
  let ran = new Set(before?.tests.map(test => test.id))
  let unloaded = before?.entry.loadFailed === true
  return (
    (entry.loadFailed && (unloaded || failing.size > 0)) ||
    tests.some(
      test =>
        test.file === entry.file &&
        test.tries[0]!.failed &&
        (failing.has(test.id) || (!ran.has(test.id) && unloaded)),
    )
  )
}
