import type { MutantVerdict, MutantState } from '../../types/run/mutant-state'
import type { IsolatedRequest, RunState } from '../../types/run/run-state'
import type { IsolatedFacts } from '../../types/adapter/isolated-result'
import type { IsolatedUnit } from '../../types/adapter/isolated-plan'
import type { TryFacts } from '../../types/adapter/try-facts'

import { getTestFileKey } from './get-test-file-key'
import { getDisplayPath } from './get-display-path'
import { pluralize } from '../text/pluralize'
import { classifyTry } from './classify-try'

/**
 * Reads the outcome of one isolated unit. A test counts as having reached the
 * mutant once it or an earlier test of the unit reached it, or, for a static
 * mutant, once the unit reached it anywhere. A unit past its hit limit is a
 * timeout of the failed test with the most hits, the first of them on a tie:
 * that one ran into the limit, while a test that failed before it says nothing
 * of the overrun, and one after it throws at its first site, as the count of
 * the unit stays over the limit. With no failed test, the limit stopped the
 * load or a hook, whose error is the message. A hang names no test, as no
 * adapter reports the try that hung. A load error kills once the unit reached
 * the mutant, and a static mutant at once, as a Node Test process that a load
 * error ends reports nothing it reached. With any other mutant the unit is
 * inconclusive, an `Error` verdict that names the load error: the load of the
 * dry run did not reach that mutant either, and an active mutant changes
 * nothing before its site returns true, so something else stopped the load. A
 * unit without a kill or a timeout is inconclusive when something else stopped
 * the tests that reach the mutant before they got to it (`readUndecidedUnit`).
 *
 * @param state - State of the run.
 * @param mutant - State of the unit's mutant.
 * @param ran - The unit, its request and what the adapter reported.
 * @param ran.request - Mutant and test file key of the unit.
 * @param ran.unit - Unit of the plan.
 * @param ran.facts - Facts the adapter reported for it.
 * @returns Kill or timeout evidence, an `Error` verdict for an inconclusive
 *   unit, `survived` for a reached pass, or null when the unit decided
 *   nothing.
 */
export function readIsolatedUnit(
  state: RunState,
  mutant: MutantState,
  ran: { request: IsolatedRequest; facts: IsolatedFacts; unit: IsolatedUnit },
): MutantVerdict | 'survived' | null {
  let { request, facts, unit } = ran
  let { analysis } = state
  let failed = facts.tests.filter(test => test.failed || test.timedOut)
  let [firstFailed] = failed
  if (facts.hits > unit.limits.hitLimit) {
    let [stopped] = failed.toSorted((left, right) => right.hits - left.hits)
    return {
      message: stopped?.message ?? facts.loadError ?? facts.hookError,
      test: stopped?.test ?? null,
      cause: 'hit-limit',
      status: 'Timeout',
      file: unit.file,
    }
  }
  if (facts.incomplete === 'hang') {
    return {
      status: 'Timeout',
      file: unit.file,
      message: null,
      cause: 'hang',
      test: null,
    }
  }
  if (facts.incomplete === 'crash') {
    return {
      test: firstFailed?.test ?? null,
      status: 'Killed',
      file: unit.file,
      cause: 'crash',
      message: null,
    }
  }
  let reached = mutant.static && facts.reached
  for (let test of facts.tests) {
    reached ||= test.reached
    let strays = analysis.strayTests.has(test.test) ? [] : test.strays
    let { outcome, cause } = classifyTry(
      { ...test, reached, strays },
      unit.limits,
      'isolated',
    )
    if (outcome === 'killed' || outcome === 'timeout') {
      return {
        message: cause === 'stray-error' ? strays[0]! : test.message,
        status: outcome === 'killed' ? 'Killed' : 'Timeout',
        file: unit.file,
        test: test.test,
        cause,
      }
    }
  }
  if (facts.timedOut) {
    return facts.reached ?
        {
          message: facts.hookError,
          cause: 'time-limit',
          status: 'Timeout',
          file: unit.file,
          test: null,
        }
      : readUndecidedUnit(state, mutant, ran)
  }
  if (facts.loadError !== null) {
    return facts.reached || mutant.static ?
        {
          message: facts.loadError,
          cause: 'load-error',
          status: 'Killed',
          file: unit.file,
          test: null,
        }
      : {
          message: `${getDisplayPath(unit.file, state.root)} failed to load before it reached this mutant: ${facts.loadError}`,
          status: 'Error',
          cause: null,
          file: null,
          test: null,
        }
  }
  if (facts.reached && facts.hookError !== null) {
    return {
      message: facts.hookError,
      cause: 'hook-error',
      status: 'Killed',
      file: unit.file,
      test: null,
    }
  }
  if (
    facts.reached &&
    facts.strays.length > 0 &&
    !analysis.strayFiles.has(request.file)
  ) {
    return {
      message: facts.strays[0]!,
      cause: 'stray-error',
      status: 'Killed',
      file: unit.file,
      test: null,
    }
  }
  return readUndecidedUnit(state, mutant, ran)
}

/**
 * Reads a unit that neither killed its mutant nor timed out with it. The unit
 * is inconclusive, an `Error` verdict that names what stopped it, when a test
 * of its file that reached the mutant in the dry run has no try, or only tries
 * that failed or ran out of time, and the unit shows what stopped it: a try
 * that failed or ran out of time, a hook error, or a stray error in a test file
 * that had none in the dry run. Every such try came before the mutant was
 * reached, as one after it is a kill or a timeout, and an active mutant changes
 * nothing before its site returns true, so what stopped the tests has nothing
 * to do with it. A test missing from the unit counts only when no test of the
 * unit passed under an id that the dry run did not have, since such a test may
 * be the missing one under another name: a name that holds the time or a
 * process id gives a test another id in each run in Node Test, Jest and Mocha.
 * A unit that shows nothing that stopped it is complete either way. Otherwise a
 * unit that reached the mutant is survived evidence, and one that did not reach
 * it decided nothing.
 *
 * @param state - State of the run.
 * @param mutant - State of the unit's mutant.
 * @param ran - The unit, its request and what the adapter reported.
 * @param ran.request - Mutant and test file key of the unit.
 * @param ran.unit - Unit of the plan.
 * @param ran.facts - Facts the adapter reported for it.
 * @returns An `Error` verdict for an inconclusive unit, `survived` for a
 *   reached pass, or null when the unit decided nothing.
 */
function readUndecidedUnit(
  state: RunState,
  mutant: MutantState,
  ran: { request: IsolatedRequest; facts: IsolatedFacts; unit: IsolatedUnit },
): MutantVerdict | 'survived' | null {
  let { request, facts, unit } = ran
  let { analysis } = state
  let stopped = facts.tests.filter(test => test.failed || test.timedOut)
  let outside =
    facts.hookError ??
    (facts.strays.length > 0 && !analysis.strayFiles.has(request.file) ?
      facts.strays[0]!
    : null)
  if (outside !== null || stopped.length > 0) {
    let passed = facts.tests.filter(test => !test.failed && !test.timedOut)
    let told = new Set(passed.map(test => test.test))
    let seen = new Set(facts.tests.map(test => test.test))
    let renamed = passed.some(test => !analysis.tests.has(test.test))
    let missed = mutant.coveredBy.filter(
      id =>
        !told.has(id) &&
        (!renamed || seen.has(id)) &&
        getTestFileKey(analysis.tests.get(id)!) === request.file,
    )
    if (missed.length > 0) {
      return {
        message: describeStop(state, unit.file, { stopped, outside, missed }),
        status: 'Error',
        cause: null,
        file: null,
        test: null,
      }
    }
  }
  return facts.reached ? 'survived' : null
}

/**
 * Describes what stopped the tests of an inconclusive unit that reach its
 * mutant, naming its test file: the first of them that failed or ran out of
 * time before it got to the mutant; else the hook or stray error; else the
 * first test that failed or ran out of time, after which the tests that reach
 * the mutant did not run.
 *
 * @param state - State of the run.
 * @param file - Absolute path of the test file.
 * @param stop - What stopped the unit and which tests it kept from the mutant.
 * @param stop.stopped - Tries that failed or ran out of time, in file order.
 * @param stop.outside - The hook error, or a stray error of a test file that
 *   had none in the dry run, or null.
 * @param stop.missed - Ids of the tests that reach the mutant and did not get
 *   to it.
 * @returns One or two sentences.
 */
function describeStop(
  state: RunState,
  file: string,
  stop: { outside: string | null; stopped: TryFacts[]; missed: string[] },
): string {
  let display = getDisplayPath(file, state.root)
  let own = stop.stopped.find(test => stop.missed.includes(test.test))
  if (own !== undefined) {
    let [verb, end] = describeTry(own)
    return `"${nameTest(state, own.test)}" in ${display} ${verb} before it reached this mutant${end}`
  }
  let count = stop.missed.length
  let tests = `${pluralize(count, 'test')} in ${display} that ${count === 1 ? 'reaches' : 'reach'} this mutant did not run`
  if (stop.outside !== null) {
    return `${tests}: ${stop.outside}`
  }
  let first = stop.stopped[0]!
  let [verb, end] = describeTry(first)
  return `${tests} after "${nameTest(state, first.test)}" ${verb}${end}`
}

/**
 * Tells how a try failed or ran out of time: past the time limit of its test
 * file when mootant's timer stopped it, which leaves no message, else by the
 * test runner's own timeout or failure, with its message.
 *
 * @param test - Try that failed or ran out of time.
 * @returns The verb and the end of the sentence.
 */
function describeTry(test: TryFacts): [verb: string, end: string] {
  let end = test.message === null ? '.' : `: ${test.message}`
  if (!test.timedOut) {
    return ['failed', end]
  }
  return [
    test.message === null ?
      'ran past the time limit of its test file'
    : 'ran out of time',
    end,
  ]
}

/**
 * Names a test by its name in the dry run, or by its id when the dry run had no
 * test with that id.
 *
 * @param state - State of the run.
 * @param test - Id of the test that a try reported.
 * @returns Full name of the test, or its id.
 */
function nameTest(state: RunState, test: string): string {
  return state.analysis.tests.get(test)?.name ?? test
}
