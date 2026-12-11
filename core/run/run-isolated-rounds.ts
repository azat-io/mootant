import type { IsolatedRequest, RunState } from '../../types/run/run-state'
import type { AdapterSession } from '../../types/adapter/adapter-session'

import { applyIsolatedResult } from './apply-isolated-result'
import { countVerdicts } from './count-verdicts'
import { numberChains } from './number-chains'
import { planIsolated } from './plan-isolated'
import { getFileCost } from './get-file-cost'
import { countRun } from './count-run'

/**
 * Runs the isolated path in rounds, one run of the test runner each, until no
 * undecided mutant has a test file left and no retry or confirmation is
 * pending. Every undecided isolated mutant takes its next test files in the
 * order of `routeIsolated`, the likeliest to kill it first: one in the first
 * and the second round, then twice as many as in the round before (2, 4, 8, and
 * so on), so a mutant stops at the batch of the file that killed it, and a
 * survivor, which must run every file, needs only a few rounds. Idle workers
 * take no extra files: without parallel units a unit can wait for another of
 * its test file, and the pool runs units in order, so extra files may make a
 * round longer, and measurements showed no gain. A mutant whose timeout waits
 * for its confirmation, or whose crash or kill waits for one more run of its
 * unit, takes no new files until that run decides it. The verdict comes from
 * the first file with evidence (`decideEvidence`), so it does not depend on the
 * batches or the workers. A round also runs the retries and confirmations of
 * the round before. A request lives at most ten rounds, as a unit missing twice
 * gets an `Error` verdict, and so does a second inconclusive unit of the mutant
 * in the test file, a second crash of it kills, a third kill of it counts, and
 * a timeout is confirmed once, or twice when the confirmation of a timer goes
 * over the hit limit, so the rounds end. While a round runs, its units count in
 * the live verdict counts as they end (`previewIsolatedUnit`), and every mutant
 * is counted again once its result is recorded (`countVerdicts`). With parallel
 * units (`RunState.parallelUnits`) the units of one test file form no serial
 * chain in the estimate of a round.
 *
 * @param session - Live test runner.
 * @param state - State of the run, updated in place.
 */
export async function runIsolatedRounds(
  session: AdapterSession,
  state: RunState,
): Promise<void> {
  await runRounds(session, state, { carried: [], round: 0 })
}

/**
 * Runs one isolated round: the requests carried over from the round before that
 * are still undecided, and the next test files of every undecided mutant. Its
 * start tells how many of its mutants confirm a timeout, else run again after a
 * lost result, an inconclusive unit, a crash or a kill, else, after the first
 * round, run with more test files, so that the progress names the round by what
 * it holds and counts each mutant once.
 *
 * @param session - Live test runner.
 * @param state - State of the run, updated in place.
 * @param progress - Requests carried over and rounds so far.
 * @param progress.carried - Retries and confirmations of the round before.
 * @param progress.round - Rounds so far.
 * @returns Retries and confirmations for the next round, or null when the round
 *   had nothing to run.
 */
async function runRound(
  session: AdapterSession,
  state: RunState,
  progress: { carried: IsolatedRequest[]; round: number },
): Promise<IsolatedRequest[] | null> {
  let { carried, round } = progress
  let requests = carried.filter(
    request => state.mutants.get(request.mutant)!.verdict === null,
  )
  let next = [...state.mutants.values()].filter(
    mutant =>
      mutant.path === 'isolated' &&
      mutant.verdict === null &&
      mutant.files.length > 0 &&
      ![...mutant.evidence.values()].includes('confirming'),
  )
  let size = round === 0 ? 1 : 2 ** (round - 1)
  let taken = new Map(
    next.map(mutant => [mutant, mutant.files.splice(0, size)]),
  )
  for (let [mutant, files] of taken) {
    for (let file of files) {
      requests.push({
        mutant: mutant.mutant.id,
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        file,
      })
    }
  }
  if (requests.length === 0) {
    return null
  }
  let plan = planIsolated(state, requests)
  let mutants = new Set(requests.map(({ mutant }) => mutant))
  let held = {
    confirming: new Set<string>(),
    survivors: new Set<string>(),
    retrying: new Set<string>(),
  }
  for (let request of requests) {
    if (request.confirming) {
      held.confirming.add(request.mutant)
    } else if (
      request.retried ||
      request.crashed ||
      request.inconclusive === true ||
      request.kills !== undefined
    ) {
      held.retrying.add(request.mutant)
    } else if (round > 0) {
      held.survivors.add(request.mutant)
    }
  }
  for (let mutant of held.confirming) {
    held.retrying.delete(mutant)
  }
  for (let mutant of [...held.confirming, ...held.retrying]) {
    held.survivors.delete(mutant)
  }
  countRun(state, 'isolated', {
    costs: requests.map((request, index) =>
      request.confirming ?
        plan.units[index]!.limits.timeout
      : getFileCost(state, request.file),
    ),
    chains:
      state.parallelUnits === true ?
        requests.map((_request, index) => index)
      : numberChains(requests.map(request => request.file)),
    confirming: held.confirming.size,
    survivors: held.survivors.size,
    retrying: held.retrying.size,
    workers: state.workers,
    mutants: mutants.size,
  })
  if (state.live !== null) {
    state.live.running = { requests, plan }
  }
  let result = await session.runIsolated(plan)
  if (state.live !== null) {
    state.live.running = null
    state.live.preview.clear()
  }
  let pending = applyIsolatedResult(state, { requests, plan }, result)
  countVerdicts(state)
  return pending
}

/**
 * Runs isolated rounds from the given one until nothing is left to run.
 *
 * @param session - Live test runner.
 * @param state - State of the run, updated in place.
 * @param progress - Requests carried over and the number of the round.
 * @param progress.carried - Retries and confirmations of the round before.
 * @param progress.round - Rounds so far.
 */
async function runRounds(
  session: AdapterSession,
  state: RunState,
  progress: { carried: IsolatedRequest[]; round: number },
): Promise<void> {
  let carried = await runRound(session, state, progress)
  if (carried !== null) {
    await runRounds(session, state, { round: progress.round + 1, carried })
  }
}
