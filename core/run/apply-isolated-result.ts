import type {
  IsolatedUnit,
  IsolatedPlan,
} from '../../types/adapter/isolated-plan'
import type { IsolatedRequest, RunState } from '../../types/run/run-state'
import type { IsolatedResult } from '../../types/adapter/isolated-result'
import type { MutantState } from '../../types/run/mutant-state'

import { readIsolatedUnit } from './read-isolated-unit'
import { getUnitEvidence } from './get-unit-evidence'
import { getDisplayPath } from './get-display-path'
import { decideEvidence } from './decide-evidence'

/**
 * Message of a mutant whose units went missing twice.
 */
const UNREPORTED = 'The test runner did not report this mutant.'

/**
 * Records what an isolated run reported, unit by unit. A unit that exceeded its
 * hit limit, a hang, or a test or suite hook that ran out of time after the
 * mutant was reached is a timeout that waits for a confirmation with doubled
 * time, and past the hit limit with a raised one, or is final when the unit was
 * one (`getUnitEvidence`); a crash runs the unit once more with the limits it
 * had and kills only when an earlier unit of the mutant in the test file
 * crashed too, as something else can end its process; a load error, failed
 * suite hook or file teardown in a unit that reached the mutant, a load error
 * of a static mutant, or a test that failed or threw a stray error after the
 * mutant was reached is a kill, which runs the unit once more with the limits
 * it had, as a test can fail by chance, and counts once a later unit fails the
 * same test, or with no test the same way, or a third unit fails after a
 * failure of another test (`getUnitEvidence`); a unit that reached the mutant
 * and passed is survived evidence. A kill that did not count, as the unit after
 * it passed or the test file ended with an `Error`, gets an `unconfirmed-kill`
 * warning. The dry run had no failed suite hook, since one fails the dry run.
 * Stray errors of tests and test files that had them in the dry run prove
 * nothing. A unit without facts is planned once more, then gives an `Error`
 * verdict unless another file has evidence. So does an inconclusive unit, which
 * something else stopped before the tests that reach the mutant got to it
 * (`readIsolatedUnit`): it runs once more with the limits it had, and a second
 * inconclusive unit of the mutant in the test file gives its `Error` and a
 * `tests-stopped-early` warning. The verdict of a mutant follows
 * `decideEvidence`: the kill or timeout of its first test file in the order of
 * `routeIsolated` that has one, once every file before it is done; a timeout
 * waiting for its confirmation, a crash or a kill waiting for one more run or a
 * unit waiting for its retry holds back the evidence of later files, so the
 * verdict does not depend on which files ran together. Kills that count,
 * reached passes and final timeouts go to the cache of the run, which keeps
 * only what it may reuse; a timeout, a crash or a kill that waits for another
 * run does not, and the cache never keeps an `Error`. The cost of a unit counts
 * the start of its process too.
 *
 * @param state - State of the run, updated in place.
 * @param planned - The plan the run executed and the requests it was built
 *   from, in the same order.
 * @param planned.plan - Plan of the run.
 * @param planned.requests - Mutants and files of the units.
 * @param result - What the adapter reported.
 * @returns Requests for the next isolated run: retries and confirmations.
 */
export function applyIsolatedResult(
  state: RunState,
  planned: { requests: readonly IsolatedRequest[]; plan: IsolatedPlan },
  result: IsolatedResult,
): IsolatedRequest[] {
  let { requests, plan } = planned
  let facts = new Map(result.units.map(unit => [unit.unit, unit]))
  let next: IsolatedRequest[] = []
  let missing: { request: IsolatedRequest; unit: IsolatedUnit }[] = []
  let touched = new Set<MutantState>()
  for (let [index, unit] of plan.units.entries()) {
    let request = requests[index]!
    let mutant = state.mutants.get(unit.mutant)!
    let found = facts.get(index)
    if (found === undefined) {
      missing.push({ request, unit })
      continue
    }
    mutant.units += 1
    mutant.tries += 1
    mutant.duration += found.duration
    mutant.unitDuration += found.duration + (found.startup ?? 0)
    if (found.incomplete === 'hang') {
      reportHang(state, unit)
    }
    touched.add(mutant)
    let verdict = readIsolatedUnit(state, mutant, {
      facts: found,
      request,
      unit,
    })
    let evidence = getUnitEvidence(verdict, request)
    if (verdict !== null && evidence !== 'confirming') {
      state.cache?.recordUnit(mutant, request.file, {
        inputs: found.inputs,
        verdict,
      })
    }
    mutant.survived ||= verdict === 'survived'
    mutant.evidence.set(request.file, evidence)
    if (evidence === 'none') {
      reportUnconfirmed(state, { request, unit }, 'passed')
    }
    if (typeof verdict === 'object' && verdict?.status === 'Error') {
      if (typeof evidence === 'object') {
        reportStop(state, unit, evidence.message!)
        reportUnconfirmed(state, { request, unit }, 'gave no result')
      } else {
        next.push({ ...request, inconclusive: true })
      }
    } else if (evidence === 'confirming' && typeof verdict === 'object') {
      if (verdict?.cause === 'crash') {
        next.push({ ...request, crashed: true })
      } else if (verdict?.status === 'Killed') {
        next.push({ ...request, kills: [...(request.kills ?? []), verdict] })
      } else {
        next.push({
          ...request,
          raised: verdict?.cause === 'hit-limit',
          confirming: true,
          retried: false,
        })
      }
    }
  }
  for (let mutant of touched) {
    settleMutant(mutant)
  }
  for (let { request, unit } of missing) {
    let mutant = state.mutants.get(request.mutant)!
    if (mutant.verdict !== null) {
      continue
    }
    if (request.retried) {
      mutant.evidence.set(request.file, {
        message: UNREPORTED,
        status: 'Error',
        cause: null,
        file: null,
        test: null,
      })
      reportUnconfirmed(state, { request, unit }, 'gave no result')
      settleMutant(mutant)
    } else {
      if (
        !request.confirming &&
        !request.crashed &&
        request.kills === undefined
      ) {
        mutant.evidence.set(request.file, 'retrying')
      }
      next.push({ ...request, retried: true })
    }
  }
  return next
}

/**
 * Adds an `unconfirmed-kill` warning for a test file whose kills of a mutant
 * did not count, as the unit that ran after them passed or gave no result. It
 * names each failure, with its test by its name in the dry run, or by its id
 * when the dry run had no test with that id. A request that carries no kills
 * adds nothing.
 *
 * @param state - State of the run.
 * @param ran - The unit that ran after the kills and its request.
 * @param ran.request - Mutant, test file and kills of the unit.
 * @param ran.unit - Unit of the plan.
 * @param outcome - What the unit did instead of failing again.
 */
function reportUnconfirmed(
  state: RunState,
  ran: { request: IsolatedRequest; unit: IsolatedUnit },
  outcome: 'gave no result' | 'passed',
): void {
  let { request, unit } = ran
  if (request.kills === undefined) {
    return
  }
  let display = getDisplayPath(unit.file, state.root)
  let failures = request.kills.map(({ message, test }) =>
    [
      test === null ? null : (
        `"${state.analysis.tests.get(test)?.name ?? test}"`
      ),
      message,
    ]
      .filter(part => part !== null)
      .join(' '),
  )
  let twice = failures.length > 1
  state.diagnostics.push({
    message: `The test file ${display} failed with mutant ${unit.mutant}${twice ? ' twice' : ''} and ${outcome} when it ran again, so the ${twice ? 'failures' : 'failure'} did not count: ${failures.join('; ')}`,
    code: 'unconfirmed-kill',
    severity: 'warning',
    file: display,
    column: null,
    line: null,
  })
}

/**
 * Adds a `tests-stopped-early` warning for an isolated unit that was
 * inconclusive a second time: its test file gave the mutant no verdict, while
 * another test file may still decide it.
 *
 * @param state - State of the run.
 * @param unit - Inconclusive unit.
 * @param message - What stopped the tests of the unit that reach its mutant.
 */
function reportStop(
  state: RunState,
  unit: IsolatedUnit,
  message: string,
): void {
  let display = getDisplayPath(unit.file, state.root)
  state.diagnostics.push({
    message: `The test file ${display} gave mutant ${unit.mutant} no verdict in two runs. ${message}`,
    code: 'tests-stopped-early',
    severity: 'warning',
    file: display,
    column: null,
    line: null,
  })
}

/**
 * Adds a `worker-hang` warning for an isolated unit whose worker the adapter
 * stopped. Adapters stop a unit once it runs past its time budget, whether its
 * worker still responds or not, so the warning says that.
 *
 * @param state - State of the run.
 * @param unit - Hung unit.
 */
function reportHang(state: RunState, unit: IsolatedUnit): void {
  let display = getDisplayPath(unit.file, state.root)
  state.diagnostics.push({
    message: `The test file ${display} ran past its time budget with mutant ${unit.mutant} and was stopped.`,
    code: 'worker-hang',
    severity: 'warning',
    file: display,
    column: null,
    line: null,
  })
}

/**
 * Gives an undecided mutant its verdict once its evidence decides it
 * (`decideEvidence`).
 *
 * @param mutant - State of the mutant, updated in place.
 */
function settleMutant(mutant: MutantState): void {
  let decided = decideEvidence(mutant)
  if (decided !== null) {
    mutant.verdict = decided.verdict
  }
}
