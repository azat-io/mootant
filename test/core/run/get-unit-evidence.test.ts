import { describe, expect, it } from 'vitest'

import type { MutantVerdict } from '../../../types/run/mutant-state'
import type { IsolatedRequest } from '../../../types/run/run-state'

import { getUnitEvidence } from '../../../core/run/get-unit-evidence'

/**
 * Builds a verdict.
 *
 * @param status - Status the verdict decides.
 * @param cause - How the unit detected the mutant.
 * @param test - Id of the test that detected it; none when omitted.
 * @returns Verdict in test file `a` without a message.
 */
function createVerdict(
  status: MutantVerdict['status'],
  cause: MutantVerdict['cause'],
  test: string | null = null,
): MutantVerdict {
  return { file: '/t/a.test.ts', message: null, status, cause, test }
}

describe('getUnitEvidence', () => {
  it('waits for a confirmation of every timeout, of a hit limit until the limit was raised, of a crash until one crashed before, and of a first kill', () => {
    let request: IsolatedRequest = {
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm',
    }
    let confirming = { ...request, confirming: true }
    let raised = { ...confirming, raised: true }
    let retried = { ...request, retried: true }
    let crashed = { ...request, crashed: true }
    let timer = createVerdict('Timeout', 'time-limit')
    let hang = createVerdict('Timeout', 'hang')
    let hits = createVerdict('Timeout', 'hit-limit')
    let kill = createVerdict('Killed', 'assertion')
    let crash = createVerdict('Killed', 'crash')

    expect(getUnitEvidence(timer, request)).toBe('confirming')
    expect(getUnitEvidence(hang, request)).toBe('confirming')
    expect(getUnitEvidence(hits, request)).toBe('confirming')
    expect(getUnitEvidence(timer, confirming)).toBe(timer)
    expect(getUnitEvidence(hang, confirming)).toBe(hang)
    expect(getUnitEvidence(hits, confirming)).toBe('confirming')
    expect(getUnitEvidence(hits, raised)).toBe(hits)
    expect(getUnitEvidence(timer, crashed)).toBe('confirming')
    expect(getUnitEvidence(crash, request)).toBe('confirming')
    expect(getUnitEvidence(crash, confirming)).toBe('confirming')
    expect(getUnitEvidence(crash, raised)).toBe('confirming')
    expect(getUnitEvidence(crash, retried)).toBe('confirming')
    expect(getUnitEvidence(crash, crashed)).toBe(crash)
    expect(getUnitEvidence(crash, { ...raised, crashed: true })).toBe(crash)
    expect(getUnitEvidence(kill, request)).toBe('confirming')
    expect(getUnitEvidence('survived', request)).toBe('none')
    expect(getUnitEvidence(null, request)).toBe('none')
  })

  it('counts a kill when an earlier unit of the mutant in the test file failed the same test, and after a failure of another test waits for a third unit, whose kill counts whatever test it names', () => {
    let request: IsolatedRequest = {
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm',
    }
    let first = createVerdict('Killed', 'assertion', 'a1')
    let again = createVerdict('Killed', 'assertion', 'a1')
    let stray = createVerdict('Killed', 'stray-error', 'a1')
    let other = createVerdict('Killed', 'assertion', 'a2')
    let third = createVerdict('Killed', 'assertion', 'a3')
    let outside = createVerdict('Killed', 'hook-error')

    expect(getUnitEvidence(again, { ...request, kills: [first] })).toBe(again)
    expect(getUnitEvidence(stray, { ...request, kills: [first] })).toBe(stray)
    expect(getUnitEvidence(other, { ...request, kills: [first] })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(third, { ...request, kills: [first, other] })).toBe(
      third,
    )
    expect(
      getUnitEvidence(outside, { ...request, kills: [first, other] }),
    ).toBe(outside)
  })

  it('counts a failure outside tests when an earlier unit of the mutant in the test file failed outside tests with the same cause, and waits for a third unit otherwise', () => {
    let request: IsolatedRequest = {
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm',
    }
    let load = createVerdict('Killed', 'load-error')
    let reload = createVerdict('Killed', 'load-error')
    let hook = createVerdict('Killed', 'hook-error')
    let hookAgain = createVerdict('Killed', 'hook-error')
    let stray = createVerdict('Killed', 'stray-error')
    let strayAgain = createVerdict('Killed', 'stray-error')
    let failed = createVerdict('Killed', 'assertion', 'a1')

    expect(getUnitEvidence(reload, { ...request, kills: [load] })).toBe(reload)
    expect(getUnitEvidence(hookAgain, { ...request, kills: [hook] })).toBe(
      hookAgain,
    )
    expect(getUnitEvidence(strayAgain, { ...request, kills: [stray] })).toBe(
      strayAgain,
    )
    expect(getUnitEvidence(hook, { ...request, kills: [load] })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(failed, { ...request, kills: [load] })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(load, { ...request, kills: [failed] })).toBe(
      'confirming',
    )
  })

  it('keeps a first kill waiting in a timeout confirmation, a crash rerun, a retry or an inconclusive rerun, while a timeout or a crash after a kill waits for its own confirmation', () => {
    let request: IsolatedRequest = {
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm',
    }
    let kill = createVerdict('Killed', 'assertion', 'a1')
    let timer = createVerdict('Timeout', 'time-limit', 'a1')
    let crash = createVerdict('Killed', 'crash')
    let waiting = { ...request, kills: [kill] }

    expect(getUnitEvidence(kill, { ...request, confirming: true })).toBe(
      'confirming',
    )
    expect(
      getUnitEvidence(kill, { ...request, confirming: true, raised: true }),
    ).toBe('confirming')
    expect(getUnitEvidence(kill, { ...request, crashed: true })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(kill, { ...request, retried: true })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(kill, { ...request, inconclusive: true })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(timer, waiting)).toBe('confirming')
    expect(getUnitEvidence(crash, waiting)).toBe('confirming')
    expect(getUnitEvidence(timer, { ...waiting, confirming: true })).toBe(timer)
    expect(getUnitEvidence(crash, { ...waiting, crashed: true })).toBe(crash)
  })

  it('runs an inconclusive unit once more, keeping a timeout or a crash it reruns waiting, and gives its Error after an earlier one', () => {
    let request: IsolatedRequest = {
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm',
    }
    let inconclusive = { ...request, inconclusive: true }
    let stopped = createVerdict('Error', null)

    expect(getUnitEvidence(stopped, request)).toBe('retrying')
    expect(getUnitEvidence(stopped, { ...request, retried: true })).toBe(
      'retrying',
    )
    expect(getUnitEvidence(stopped, { ...request, crashed: true })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(stopped, { ...request, confirming: true })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(stopped, inconclusive)).toBe(stopped)
    expect(
      getUnitEvidence(stopped, { ...inconclusive, confirming: true }),
    ).toBe(stopped)
  })

  it('keeps an inconclusive unit of a mutant whose kill waits waiting, and gives its Error after an earlier inconclusive one', () => {
    let request: IsolatedRequest = {
      kills: [createVerdict('Killed', 'assertion', 'a1')],
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm',
    }
    let stopped = createVerdict('Error', null)

    expect(getUnitEvidence(stopped, request)).toBe('confirming')
    expect(getUnitEvidence(stopped, { ...request, retried: true })).toBe(
      'confirming',
    )
    expect(getUnitEvidence(stopped, { ...request, inconclusive: true })).toBe(
      stopped,
    )
  })
})
