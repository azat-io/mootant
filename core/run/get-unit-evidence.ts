import type { IsolatedEvidence } from '../../types/run/isolated-evidence'
import type { MutantVerdict } from '../../types/run/mutant-state'
import type { IsolatedRequest } from '../../types/run/run-state'

/**
 * Turns the outcome of an isolated unit into the evidence of its test file: an
 * inconclusive unit waits for one more run, as a lost one does, and keeps a
 * timeout, a crash or a kill it reran waiting, unless an earlier unit of the
 * mutant in the test file was inconclusive too, which gives its `Error`; a
 * crash waits for one more run of the unit, as something else, such as the OOM
 * killer or a `kill -9`, can end its process too, unless an earlier unit of the
 * mutant in the test file crashed, while a lost result confirms nothing; any
 * other kill waits for one more run too, as a test can fail by chance, and
 * counts once an earlier unit of the mutant in the test file failed the same
 * test, or with no test the same way, such as a load error, or once two earlier
 * units failed, since a test can get another id in each run and an error can
 * land in whichever test is running; a timeout waits for its confirmation,
 * unless the unit confirmed one with what stopped it: a timer or a hang in any
 * confirming unit, the hit limit only in one with the raised limit, since a
 * mutant that only makes code hotter goes over the hit limit too, also when the
 * doubled time of a timer's confirmation lets it reach its hot code. Neither a
 * timeout nor a crash confirms a kill, and a kill confirms neither. A reached
 * pass and a unit that decided nothing are done without a verdict.
 *
 * @param verdict - Outcome of the unit (`readIsolatedUnit`).
 * @param request - Mutant and test file of the unit.
 * @returns Evidence of the test file.
 */
export function getUnitEvidence(
  verdict: MutantVerdict | 'survived' | null,
  request: IsolatedRequest,
): IsolatedEvidence {
  if (verdict === 'survived' || verdict === null) {
    return 'none'
  }
  if (verdict.status === 'Error' && request.inconclusive !== true) {
    let held =
      request.confirming || request.crashed || request.kills !== undefined
    return held ? 'confirming' : 'retrying'
  }
  if (verdict.cause === 'crash') {
    return request.crashed ? verdict : 'confirming'
  }
  if (verdict.status === 'Killed') {
    let kills = request.kills ?? []
    let repeated = kills.some(
      kill =>
        kill.test === verdict.test &&
        (verdict.test !== null || kill.cause === verdict.cause),
    )
    return repeated || kills.length > 1 ? verdict : 'confirming'
  }
  let confirmed =
    verdict.cause === 'hit-limit' ? request.raised : request.confirming
  if (!confirmed && verdict.status === 'Timeout') {
    return 'confirming'
  }
  return verdict
}
