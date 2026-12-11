import { describe, expect, it, vi } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { DryRunResult } from '../../../types/adapter/dry-run-result'
import type { IsolatedPlan } from '../../../types/adapter/isolated-plan'
import type { MutantVerdict } from '../../../types/run/mutant-state'
import type { IsolatedRequest } from '../../../types/run/run-state'
import type { FakeWorld } from '../../helpers/create-fake-adapter'
import type { TryFacts } from '../../../types/adapter/try-facts'
import type { RunCache } from '../../../types/cache/run-cache'

import { createHitLimitError } from '../../../core/runtime/create-hit-limit-error'
import { applyIsolatedResult } from '../../../core/run/apply-isolated-result'
import { getFinalStatus } from '../../../core/run/get-final-status'
import { createFakeCache } from '../../helpers/create-fake-cache'
import { planIsolated } from '../../../core/run/plan-isolated'
import { createTestRun } from '../../helpers/create-test-run'

/**
 * Message of a mutant whose units went missing twice.
 */
const UNREPORTED = 'The test runner did not report this mutant.'

/**
 * Runs units of the given mutants in `/t/a.test.ts` round after round in one
 * run, each round the requests the round before returned, and records the
 * results.
 *
 * @param world - Simulated project.
 * @param mutants - Ids of the pending mutants, run in the first round.
 * @param options - Changes to the units, and the cache.
 * @param options.rounds - Changes the facts of a unit of a mutant, one function
 *   per round; a unit whose `unit` becomes -1 goes missing.
 * @param options.cache - Cache of the run; none by default.
 * @returns State after the last round, the plans of the rounds and the requests
 *   each round returned.
 */
async function applyRounds(
  world: FakeWorld,
  mutants: string[],
  options: {
    rounds: ((facts: IsolatedFacts, mutant: string) => IsolatedFacts)[]
    cache?: RunCache
  },
): Promise<{
  state: Awaited<ReturnType<typeof createTestRun>>['state']
  next: IsolatedRequest[][]
  plans: IsolatedPlan[]
}> {
  let { session, state } = await createTestRun(world, {
    isolate: true,
    mutants,
  })
  state.cache = options.cache ?? null
  let plans: IsolatedPlan[] = []
  let next: IsolatedRequest[][] = []

  /**
   * Runs the requests of a round with its changes, then the requests it
   * returned in the next round, until no round is left.
   *
   * @param requests - What the round runs, one unit each.
   * @param round - Number of the round, from 0.
   */
  async function runRound(
    requests: IsolatedRequest[],
    round: number,
  ): Promise<void> {
    let change = options.rounds[round]
    if (change === undefined) {
      return
    }
    let plan = planIsolated(state, requests)
    let result = await session.runIsolated(plan)
    let units = result.units
      .map(facts => change(facts, plan.units[facts.unit]!.mutant))
      .filter(facts => facts.unit >= 0)
    let pending = applyIsolatedResult(state, { requests, plan }, { units })
    plans.push(plan)
    next.push(pending)
    await runRound(pending, round + 1)
  }

  await runRound(
    mutants.map(mutant => ({
      file: '/t/a.test.ts',
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant,
    })),
    0,
  )
  return { state, plans, next }
}

/**
 * Runs one isolated unit per mutant in `/t/a.test.ts` and records the result.
 *
 * @param world - Simulated project.
 * @param mutants - Ids of the pending mutants, each run once.
 * @param options - Changes to the units and requests.
 * @param options.change - Changes the facts of a unit, or drops them with null.
 * @param options.request - Fields of the requests that differ from a first,
 *   unconfirmed run.
 * @param options.cache - Cache of the run; none by default.
 * @returns State after the run and the requests for the next one.
 */
async function apply(
  world: FakeWorld,
  mutants: string[],
  options: {
    change?(facts: IsolatedFacts): IsolatedFacts | null
    request?: Partial<IsolatedRequest>
    cache?: RunCache
  } = {},
): Promise<{
  state: Awaited<ReturnType<typeof createTestRun>>['state']
  next: IsolatedRequest[]
}> {
  let { session, state } = await createTestRun(world, {
    isolate: true,
    mutants,
  })
  let requests = mutants.map(mutant => ({
    file: '/t/a.test.ts',
    confirming: false,
    crashed: false,
    retried: false,
    raised: false,
    mutant,
    ...options.request,
  }))
  let plan = planIsolated(state, requests)
  let result = await session.runIsolated(plan)
  let units = result.units
    .map(facts => options.change?.(facts) ?? facts)
    .filter(facts => facts.unit >= 0)
  state.cache = options.cache ?? null
  let next = applyIsolatedResult(state, { requests, plan }, { units })
  return { state, next }
}

/**
 * Makes the try of a test fail or run out of time before it reached the mutant,
 * as something else would.
 *
 * @param facts - Facts of a unit.
 * @param test - Id of the test.
 * @param stop - How the try stopped; by default it ran out of time.
 * @returns The facts of the unit with the try changed.
 */
function stopTest(
  facts: IsolatedFacts,
  test: string,
  stop: Partial<Pick<TryFacts, 'timedOut' | 'message' | 'failed'>>,
): IsolatedFacts {
  return {
    ...facts,
    tests: facts.tests.map(entry =>
      entry.test === test ?
        { ...entry, timedOut: true, reached: false, failed: true, ...stop }
      : entry,
    ),
  }
}

/**
 * Makes the try of a test fail after it reached the mutant.
 *
 * @param facts - Facts of a unit.
 * @param test - Id of the test.
 * @param message - Failure message of the try.
 * @returns The facts of the unit with the try changed.
 */
function failTest(
  facts: IsolatedFacts,
  test: string,
  message: string,
): IsolatedFacts {
  return {
    ...facts,
    tests: facts.tests.map(entry =>
      entry.test === test ? { ...entry, failed: true, message } : entry,
    ),
  }
}

/**
 * Gives every test of a dry run the name `named <id>`.
 *
 * @param result - What the dry run reported.
 * @returns The result with the tests named.
 */
function nameTests(result: DryRunResult): DryRunResult {
  return {
    ...result,
    tests: result.tests.map(test => ({ ...test, name: `named ${test.id}` })),
  }
}

describe('applyIsolatedResult', () => {
  it('runs a unit once more after a failure, a load error or a stray error that killed its mutant, as after a crash, and costs units with their start', async () => {
    let { state, next } = await apply(
      {
        tests: [
          {
            covers: ['passed', 'stray', 'crash'],
            file: '/t/a.test.ts',
            id: 'a1',
          },
          {
            covers: ['failed', 'passed', 'stray', 'crash'],
            kills: { failed: 'expected 1 to be 2' },
            file: '/t/a.test.ts',
            duration: 3,
            id: 'a2',
          },
        ],
        files: [
          {
            loadCovers: ['loading'],
            loadKills: ['loading'],
            file: '/t/a.test.ts',
          },
        ],
      },
      ['failed', 'loading', 'crash', 'stray', 'passed'],
      {
        change: facts => {
          if (facts.unit === 0) {
            return { ...facts, startup: 120 }
          }
          if (facts.unit === 2) {
            return { ...facts, incomplete: 'crash' }
          }
          if (facts.unit === 3) {
            return { ...facts, strays: ['late boom'] }
          }
          return facts
        },
      },
    )

    expect(next).toStrictEqual([
      {
        kills: [
          {
            message: 'expected 1 to be 2',
            file: '/t/a.test.ts',
            cause: 'assertion',
            status: 'Killed',
            test: 'a2',
          },
        ],
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'failed',
        retried: false,
        crashed: false,
        raised: false,
      },
      {
        kills: [
          {
            file: '/t/a.test.ts',
            message: 'load boom',
            cause: 'load-error',
            status: 'Killed',
            test: null,
          },
        ],
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'loading',
        retried: false,
        crashed: false,
        raised: false,
      },
      {
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'crash',
        retried: false,
        crashed: true,
        raised: false,
      },
      {
        kills: [
          {
            file: '/t/a.test.ts',
            cause: 'stray-error',
            message: 'late boom',
            status: 'Killed',
            test: null,
          },
        ],
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'stray',
        retried: false,
        crashed: false,
        raised: false,
      },
    ])
    expect(state.mutants.get('failed')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      unitDuration: 124,
      verdict: null,
      duration: 4,
      units: 1,
      tries: 1,
    })
    expect(state.mutants.get('loading')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(state.mutants.get('crash')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      survived: false,
      verdict: null,
      units: 1,
      tries: 1,
    })
    expect(state.mutants.get('stray')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(state.mutants.get('passed')).toMatchObject({
      survived: true,
      verdict: null,
    })
    expect(state.diagnostics).toStrictEqual([])
  })

  it('kills on a second crash only, and runs a crashed retry or confirmation once more as it was planned', async () => {
    let world: FakeWorld = {
      tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }],
    }
    /**
     * Ends the process of a unit before the end of its test file.
     *
     * @param facts - Facts of a unit.
     * @returns The facts of a crashed unit.
     */
    function crash(facts: IsolatedFacts): IsolatedFacts {
      return { ...facts, incomplete: 'crash' }
    }
    let again = await apply(world, ['m1'], {
      request: { crashed: true },
      change: crash,
    })
    let lost = await apply(world, ['m1'], {
      request: { retried: true },
      change: crash,
    })
    let confirmation = await apply(world, ['m1'], {
      request: { confirming: true, raised: true },
      change: crash,
    })

    expect(again.next).toStrictEqual([])
    expect(again.state.mutants.get('m1')!.verdict).toStrictEqual({
      file: '/t/a.test.ts',
      status: 'Killed',
      cause: 'crash',
      message: null,
      test: null,
    })
    expect(lost.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: false,
        crashed: true,
        retried: true,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(confirmation.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: true,
        retried: false,
        crashed: true,
        mutant: 'm1',
        raised: true,
      },
    ])
    expect(lost.state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(confirmation.state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(confirmation.state.diagnostics).toStrictEqual([])
  })

  it('waits to confirm loops, hangs and slow tests', async () => {
    let { state, next } = await apply(
      {
        tests: [
          {
            covers: ['looped', 'slow', 'hung'],
            file: '/t/a.test.ts',
            loops: ['looped'],
            hangs: ['slow'],
            id: 'a1',
          },
        ],
      },
      ['looped', 'slow', 'hung'],
      {
        change: facts =>
          facts.unit === 2 ? { ...facts, incomplete: 'hang' } : facts,
      },
    )

    expect(state.mutants.get('looped')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: true,
        mutant: 'looped',
        crashed: false,
        retried: false,
        raised: true,
      },
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: false,
        mutant: 'slow',
        raised: false,
      },
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: false,
        mutant: 'hung',
        raised: false,
      },
    ])
    expect(state.diagnostics).toStrictEqual([
      {
        message:
          'The test file t/a.test.ts ran past its time budget with mutant hung and was stopped.',
        code: 'worker-hang',
        file: 't/a.test.ts',
        severity: 'warning',
        column: null,
        line: null,
      },
    ])
  })

  it('makes timeouts final when the unit confirms them, a hit limit once the limit was raised', async () => {
    let world: FakeWorld = {
      tests: [
        {
          kills: { looped: 'MootantHitLimitError' },
          covers: ['slow', 'hung', 'looped'],
          file: '/t/a.test.ts',
          loops: ['looped'],
          hangs: ['slow'],
          id: 'a1',
        },
      ],
    }
    let timers = await apply(world, ['slow', 'hung'], {
      change: facts =>
        facts.unit === 1 ? { ...facts, incomplete: 'hang' } : facts,
      request: { confirming: true },
    })
    let raised = await apply(world, ['looped'], {
      request: { confirming: true, raised: true },
    })

    expect(timers.state.mutants.get('slow')!.verdict).toMatchObject({
      cause: 'time-limit',
      status: 'Timeout',
      test: 'a1',
    })
    expect(timers.state.mutants.get('hung')!.verdict).toMatchObject({
      status: 'Timeout',
      cause: 'hang',
    })
    expect(raised.state.mutants.get('looped')!.verdict).toMatchObject({
      message: 'MootantHitLimitError',
      cause: 'hit-limit',
      test: 'a1',
    })
  })

  it('gives the cache final evidence only, not a timeout or a kill that waits for another unit', async () => {
    let world: FakeWorld = {
      tests: [
        {
          covers: ['looped', 'passed', 'late'],
          file: '/t/a.test.ts',
          loops: ['looped'],
          id: 'a1',
        },
        { file: '/t/a.test.ts', covers: ['lost'], id: 'a2' },
        {
          kills: { killed: 'expected 1 to be 2' },
          file: '/t/a.test.ts',
          covers: ['killed'],
          id: 'a3',
        },
      ],
    }
    /**
     * Records the evidence a run gives its cache.
     *
     * @param options - How the run goes, as `apply` takes it.
     * @returns Mutant, status and cause of each recorded verdict.
     */
    async function record(
      options: Parameters<typeof apply>[2],
    ): Promise<unknown[]> {
      let recordUnit = vi.fn<RunCache['recordUnit']>()
      await apply(
        world,
        ['looped', 'passed', 'late', 'lost', 'unreached', 'killed'],
        { ...options, cache: createFakeCache({ recordUnit }) },
      )
      return recordUnit.mock.calls.map(([mutant, file, { verdict }]) => [
        mutant.mutant.id,
        file,
        typeof verdict === 'string' ? verdict : [verdict.status, verdict.cause],
      ])
    }
    /**
     * Drops the unit of `lost` and gives `late` hits over its limit.
     *
     * @param facts - Facts of a unit.
     * @returns Changed facts, or a unit the run never reported.
     */
    function change(facts: IsolatedFacts): IsolatedFacts {
      if (facts.unit === 3) {
        return { ...facts, unit: -1 }
      }
      return facts.unit === 2 ?
          {
            ...facts,
            tests: facts.tests.map(test => ({ ...test, hits: 1_000_000 })),
            hits: 1_000_000,
          }
        : facts
    }

    await expect(record({ change })).resolves.toStrictEqual([
      ['passed', '/t/a.test.ts', 'survived'],
    ])
    await expect(
      record({ request: { confirming: true }, change }),
    ).resolves.toStrictEqual([['passed', '/t/a.test.ts', 'survived']])
    await expect(
      record({ request: { confirming: true, raised: true }, change }),
    ).resolves.toStrictEqual([
      ['looped', '/t/a.test.ts', ['Timeout', 'hit-limit']],
      ['passed', '/t/a.test.ts', 'survived'],
      ['late', '/t/a.test.ts', 'survived'],
    ])
  })

  it('keeps a hang of a unit with the raised limit a hang, with its warning', async () => {
    let { state } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['looped'], id: 'a1' }] },
      ['looped'],
      {
        change: facts => ({ ...facts, incomplete: 'hang' }),
        request: { confirming: true, raised: true },
      },
    )

    /**
     * The raised limit may have held: a teardown can hang after the hot code.
     */
    expect(state.mutants.get('looped')!.verdict).toMatchObject({
      status: 'Timeout',
      cause: 'hang',
      test: null,
    })
    expect(state.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual([
      'worker-hang',
    ])
  })

  it('confirms a hit limit once more with the raised limit when the confirmation of a timer goes over it', async () => {
    let { state, next } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['late'], id: 'a1' }] },
      ['late'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test => ({ ...test, hits: 1_000_000 })),
          hits: 1_000_000,
        }),
        request: { confirming: true },
      },
    )

    expect(state.mutants.get('late')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: false,
        mutant: 'late',
        raised: true,
      },
    ])
  })

  it.each<[string, Record<string, [number, string] | null>, string]>([
    [
      'a test that failed before it',
      {
        a2: [999_000, createHitLimitError('m1', 100_000).message],
        a1: [10, 'expect(received).toBe(expected)'],
        a3: null,
      },
      'a2',
    ],
    [
      'a later test that threw the error of the limit at its first site',
      {
        a3: [1, createHitLimitError('m1', 100_000).message],
        a2: [999_000, 'expect(received).toThrow(expected)'],
        a1: null,
      },
      'a2',
    ],
  ])(
    'names the failed test with the most hits and its message, which ran into the hit limit, not %s',
    async (_name, failures, expected) => {
      let { state } = await apply(
        {
          tests: ['a1', 'a2', 'a3'].map(id => ({
            file: '/t/a.test.ts',
            covers: ['m1'],
            id,
          })),
        },
        ['m1'],
        {
          change: facts => ({
            ...facts,
            tests: facts.tests.map(test => {
              let failure = failures[test.test] ?? null
              return failure === null ? test : (
                  {
                    ...test,
                    message: failure[1],
                    hits: failure[0],
                    failed: true,
                  }
                )
            }),
            hits: 100_000_000,
          }),
          request: { confirming: true, raised: true },
        },
      )

      expect(state.mutants.get('m1')!.verdict).toMatchObject({
        message: failures[expected]![1],
        cause: 'hit-limit',
        status: 'Timeout',
        test: expected,
      })
    },
  )

  it('takes the message of a hit limit that stopped the load, with no test named', async () => {
    let stopped = createHitLimitError('m1', 100_000).message
    let { state } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }] },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          loadError: stopped,
          hits: 100_000_000,
          tests: [],
        }),
        request: { confirming: true, raised: true },
      },
    )

    expect(state.mutants.get('m1')!.verdict).toMatchObject({
      cause: 'hit-limit',
      status: 'Timeout',
      message: stopped,
      test: null,
    })
  })

  it('names no test for a hang, as the try that hung is not among the facts', async () => {
    let { state } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }] },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test => ({
            ...test,
            message: 'expect(received).toBe(expected)',
            failed: true,
          })),
          incomplete: 'hang',
        }),
        request: { confirming: true },
      },
    )

    expect(state.mutants.get('m1')!.verdict).toMatchObject({
      status: 'Timeout',
      cause: 'hang',
      test: null,
    })
  })

  it('ignores failures of a unit that never reached its mutant once the tests that reach the mutant ran', async () => {
    let { state, next } = await apply(
      {
        tests: [
          { file: '/t/a.test.ts', firstOnly: ['m1'], id: 'a1' },
          { file: '/t/a.test.ts', id: 'a2' },
        ],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test =>
            test.test === 'a2' ? { ...test, failed: true } : test,
          ),
        }),
      },
    )

    expect(next).toStrictEqual([])
    expect(state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'none']]),
      survived: false,
      verdict: null,
      units: 1,
    })
  })

  it('runs a unit once more when a test that reaches the mutant failed before it got there, even after another test reached it and passed', async () => {
    let { state, next } = await apply(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a2' },
        ],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test =>
            test.test === 'a1' ?
              {
                ...test,
                message: 'connect ECONNREFUSED 127.0.0.1:5432',
                reached: false,
                failed: true,
              }
            : test,
          ),
        }),
      },
    )

    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'retrying']]),
      survived: false,
      verdict: null,
    })
    expect(state.diagnostics).toStrictEqual([])
  })

  it('runs an inconclusive confirmation or crashed rerun once more as it was planned, and holds its mutant back', async () => {
    let world: FakeWorld = {
      tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }],
    }
    /**
     * Ends a unit as after a suite hook that failed before any test ran.
     *
     * @param facts - Facts of a unit.
     * @returns The facts of the unit with its tests skipped.
     */
    function stop(facts: IsolatedFacts): IsolatedFacts {
      return { ...facts, hookError: 'hook boom', reached: false, tests: [] }
    }
    let confirmation = await apply(world, ['m1'], {
      request: { confirming: true, raised: true },
      change: stop,
    })
    let crashed = await apply(world, ['m1'], {
      request: { crashed: true },
      change: stop,
    })

    expect(confirmation.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: true,
        retried: false,
        crashed: false,
        mutant: 'm1',
        raised: true,
      },
    ])
    expect(crashed.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: false,
        retried: false,
        crashed: true,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(
      confirmation.state.mutants.get('m1')!.evidence.get('/t/a.test.ts'),
    ).toBe('confirming')
    expect(crashed.state.mutants.get('m1')!.evidence.get('/t/a.test.ts')).toBe(
      'confirming',
    )
  })

  it('takes a unit that shows nothing that stopped it as complete, even when a test of the dry run is missing from it', async () => {
    let { state, next } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }] },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test => ({ ...test, test: 'a1 at 12:00' })),
        }),
      },
    )

    expect(next).toStrictEqual([])
    expect(state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'none']]),
      survived: true,
      verdict: null,
    })
  })

  it('takes a test that reaches the mutant as run when a test of the unit passed under a name the dry run did not have, even after another test failed before the mutant was reached', async () => {
    let { state, next } = await apply(
      {
        tests: [
          { file: '/t/a.test.ts', id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a2' },
        ],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: stopTest(facts, 'a1', {
            message: 'listen EADDRINUSE: address already in use :::4000',
            timedOut: false,
          }).tests.map(test =>
            test.test === 'a2' ? { ...test, test: 'a2 at 12:00' } : test,
          ),
        }),
      },
    )

    expect(next).toStrictEqual([])
    expect(state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'none']]),
      survived: true,
      verdict: null,
    })
  })

  it('runs a unit once more when a test that reaches the mutant failed before it got there, even when another test passed under a name the dry run did not have', async () => {
    let { next } = await apply(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a2' },
        ],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: stopTest(facts, 'a1', {
            message: 'connect ECONNREFUSED 127.0.0.1:5432',
            timedOut: false,
          }).tests.map(test =>
            test.test === 'a2' ? { ...test, test: 'a2 at 12:00' } : test,
          ),
        }),
      },
    )

    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant: 'm1',
      },
    ])
  })

  it('runs a unit once more when its test file failed to load before anything reached the mutant, even after a test passed under a name the dry run did not have', async () => {
    let { state, next } = await apply(
      {
        tests: [
          { file: '/t/a.test.ts', id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a2' },
        ],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests
            .filter(test => test.test === 'a1')
            .map(test => ({ ...test, test: 'a1 at 12:00' })),
          loadError: 'connect ECONNREFUSED 127.0.0.1:5432',
          reached: false,
        }),
      },
    )

    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'retrying']]),
      survived: false,
      verdict: null,
    })
  })

  it('takes a stray error for what stopped a unit only when its test file had none in the dry run', async () => {
    let tests: FakeWorld['tests'] = [
      { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
    ]
    /**
     * Ends a unit as after an error outside its tests that kept them from
     * running.
     *
     * @param facts - Facts of a unit.
     * @returns The facts of the unit with its tests skipped.
     */
    function stop(facts: IsolatedFacts): IsolatedFacts {
      return { ...facts, strays: ['busy'], reached: false, tests: [] }
    }
    let fresh = await apply({ tests }, ['m1'], { change: stop })
    let known = await apply(
      {
        onDry: result => ({
          ...result,
          files: result.files.map(file => ({ ...file, errors: ['busy'] })),
        }),
        tests,
      },
      ['m1'],
      { change: stop },
    )

    expect(fresh.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(known.next).toStrictEqual([])
    expect(known.state.mutants.get('m1')!.evidence.get('/t/a.test.ts')).toBe(
      'none',
    )
  })

  it.each<[string, (facts: IsolatedFacts) => IsolatedFacts, string]>([
    [
      'a test that reaches the mutant ran out of time first',
      facts => stopTest(facts, 'a2', { message: 'Test timed out in 1000ms.' }),
      '"named a2" in t/a.test.ts ran out of time before it reached this mutant: Test timed out in 1000ms.',
    ],
    [
      "a test that reaches the mutant ran past mootant's time limit first",
      facts =>
        stopTest(facts, 'a2', { timedOut: true, message: null, failed: false }),
      '"named a2" in t/a.test.ts ran past the time limit of its test file before it reached this mutant.',
    ],
    [
      'a test that reaches the mutant failed first',
      facts =>
        stopTest(facts, 'a2', {
          message: 'connect ECONNREFUSED 127.0.0.1:5432',
          timedOut: false,
        }),
      '"named a2" in t/a.test.ts failed before it reached this mutant: connect ECONNREFUSED 127.0.0.1:5432',
    ],
    [
      'a suite hook failed before any test ran',
      facts => ({
        ...facts,
        hookError: 'listen EADDRINUSE: address already in use :::4000',
        reached: false,
        tests: [],
      }),
      '2 tests in t/a.test.ts that reach this mutant did not run: listen EADDRINUSE: address already in use :::4000',
    ],
    [
      'the test file failed to load before anything reached the mutant',
      facts => ({
        ...facts,
        loadError: 'connect ECONNREFUSED 127.0.0.1:5432',
        reached: false,
        tests: [],
      }),
      't/a.test.ts failed to load before it reached this mutant: connect ECONNREFUSED 127.0.0.1:5432',
    ],
    [
      'a test before them ran out of time and the rest of the file was skipped',
      facts => ({
        ...facts,
        tests: stopTest(facts, 'a1', {
          message: 'Test timed out in 1000ms.',
        }).tests.slice(0, 1),
        reached: false,
      }),
      '2 tests in t/a.test.ts that reach this mutant did not run after "named a1" ran out of time: Test timed out in 1000ms.',
    ],
    [
      'a test that reaches the mutant ran out of time and a suite hook failed after it',
      facts => ({
        ...facts,
        tests: stopTest(facts, 'a2', {
          message: 'Test timed out in 1000ms.',
        }).tests.slice(0, 2),
        hookError: 'listen EADDRINUSE: address already in use :::4000',
        reached: false,
      }),
      '"named a2" in t/a.test.ts ran out of time before it reached this mutant: Test timed out in 1000ms.',
    ],
    [
      'a suite hook failed after a test before them ran out of time',
      facts => ({
        ...facts,
        tests: stopTest(facts, 'a1', {
          message: 'Test timed out in 1000ms.',
        }).tests.slice(0, 1),
        hookError: 'listen EADDRINUSE: address already in use :::4000',
        reached: false,
      }),
      '2 tests in t/a.test.ts that reach this mutant did not run: listen EADDRINUSE: address already in use :::4000',
    ],
    [
      'a test the dry run did not have failed without a message and the rest of the file was skipped',
      facts => ({
        ...facts,
        tests: [
          {
            ...facts.tests[0]!,
            test: 'a1 at 12:00',
            message: null,
            failed: true,
          },
        ],
        reached: false,
      }),
      '2 tests in t/a.test.ts that reach this mutant did not run after "a1 at 12:00" failed.',
    ],
  ])(
    'gives Error and a warning when a second unit is inconclusive, as %s',
    async (_name, change, message) => {
      let { state, next } = await apply(
        {
          tests: [
            { file: '/t/a.test.ts', id: 'a1' },
            { file: '/t/a.test.ts', covers: ['m1'], id: 'a2' },
            { file: '/t/a.test.ts', covers: ['m1'], id: 'a3' },
          ],
          onDry: result => ({
            ...result,
            tests: result.tests.map(test => ({
              ...test,
              name: `named ${test.id}`,
            })),
          }),
        },
        ['m1'],
        { request: { inconclusive: true }, change },
      )

      expect(next).toStrictEqual([])
      expect(state.mutants.get('m1')!.verdict).toStrictEqual({
        status: 'Error',
        cause: null,
        file: null,
        test: null,
        message,
      })
      expect(state.diagnostics).toStrictEqual([
        {
          message: `The test file t/a.test.ts gave mutant m1 no verdict in two runs. ${message}`,
          code: 'tests-stopped-early',
          file: 't/a.test.ts',
          severity: 'warning',
          column: null,
          line: null,
        },
      ])
    },
  )

  it('plans a missing unit once more, then gives up', async () => {
    let world: FakeWorld = {
      tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }],
    }
    let first = await apply(world, ['m1'], {
      change: facts => ({ ...facts, unit: -1 }),
    })
    let second = await apply(world, ['m1'], {
      change: facts => ({ ...facts, unit: -1 }),
      request: { retried: true },
    })
    let confirmation = await apply(world, ['m1'], {
      request: { confirming: true, raised: true },
      change: facts => ({ ...facts, unit: -1 }),
    })
    let crashed = await apply(world, ['m1'], {
      change: facts => ({ ...facts, unit: -1 }),
      request: { crashed: true },
    })

    expect(first.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: false,
        crashed: false,
        retried: true,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(first.state.mutants.get('m1')!.evidence.get('/t/a.test.ts')).toBe(
      'retrying',
    )
    expect(confirmation.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: true,
        mutant: 'm1',
        raised: true,
      },
    ])
    expect(
      confirmation.state.mutants.get('m1')!.evidence.has('/t/a.test.ts'),
    ).toBe(false)
    expect(crashed.next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: false,
        crashed: true,
        retried: true,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(crashed.state.mutants.get('m1')!.evidence.has('/t/a.test.ts')).toBe(
      false,
    )
    expect(second.next).toStrictEqual([])
    expect(second.state.mutants.get('m1')!.verdict).toStrictEqual({
      message: 'The test runner did not report this mutant.',
      status: 'Error',
      cause: null,
      file: null,
      test: null,
    })
  })

  it('keeps the kill of the first file for its rerun when later units of the run pass or go missing, and takes it once the rerun repeats it', async () => {
    let { session, state } = await createTestRun(
      {
        tests: [
          {
            kills: { m1: 'boom' },
            file: '/t/a.test.ts',
            covers: ['m1'],
            id: 'a1',
          },
          { file: '/t/b.test.ts', covers: ['m1'], id: 'b1' },
        ],
      },
      { mutants: ['m1'], isolate: true },
    )
    let requests = ['/t/a.test.ts', '/t/b.test.ts', '/t/b.test.ts'].map(
      file => ({
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant: 'm1',
        file,
      }),
    )
    let plan = planIsolated(state, requests)
    let result = await session.runIsolated(plan)

    let next = applyIsolatedResult(
      state,
      { requests, plan },
      { units: result.units.slice(0, 2) },
    )

    expect(next).toStrictEqual([
      {
        ...requests[0],
        kills: [
          {
            file: '/t/a.test.ts',
            cause: 'assertion',
            status: 'Killed',
            message: 'boom',
            test: 'a1',
          },
        ],
      },
      { ...requests[2], retried: true },
    ])
    expect(state.mutants.get('m1')).toMatchObject({ verdict: null, units: 2 })

    let rerun = planIsolated(state, next)
    let repeated = await session.runIsolated(rerun)
    applyIsolatedResult(state, { requests: next, plan: rerun }, repeated)

    expect(state.mutants.get('m1')).toMatchObject({
      verdict: { status: 'Killed', test: 'a1' },
      units: 4,
    })
  })

  it('holds back a later kill while an earlier file waits for its retry', async () => {
    let { session, state } = await createTestRun(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
          {
            kills: { m1: 'boom' },
            file: '/t/b.test.ts',
            covers: ['m1'],
            duration: 1,
            id: 'b1',
          },
        ],
      },
      { mutants: ['m1'], isolate: true },
    )
    let mutant = state.mutants.get('m1')!
    let requests = mutant.files.splice(0).map(file => ({
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm1',
      file,
    }))
    let plan = planIsolated(state, requests)
    let result = await session.runIsolated(plan)

    let next = applyIsolatedResult(
      state,
      { requests, plan },
      { units: result.units.slice(1) },
    )

    expect(next).toStrictEqual([
      {
        ...requests[1],
        kills: [
          {
            file: '/t/b.test.ts',
            cause: 'assertion',
            status: 'Killed',
            message: 'boom',
            test: 'b1',
          },
        ],
      },
      { ...requests[0], retried: true },
    ])
    expect(mutant.verdict).toBeNull()
    expect(mutant.evidence.get('/t/a.test.ts')).toBe('retrying')

    let retry = planIsolated(state, next)
    let retried = await session.runIsolated(retry)
    let confirming = applyIsolatedResult(
      state,
      { requests: next, plan: retry },
      {
        units: retried.units.map(facts =>
          retry.units[facts.unit]!.file === '/t/a.test.ts' ?
            { ...facts, hits: facts.hits + 1_000_000 }
          : facts,
        ),
      },
    )

    expect(confirming).toStrictEqual([
      { ...requests[0], confirming: true, raised: true },
    ])
    expect(mutant.verdict).toBeNull()
    expect(mutant.evidence.get('/t/a.test.ts')).toBe('confirming')

    let confirmation = planIsolated(state, confirming)
    let confirmed = await session.runIsolated(confirmation)
    applyIsolatedResult(
      state,
      { requests: confirming, plan: confirmation },
      {
        units: confirmed.units.map(facts => ({
          ...facts,
          hits: confirmation.units[0]!.limits.hitLimit + 1,
        })),
      },
    )

    expect(mutant.verdict).toMatchObject({
      file: '/t/a.test.ts',
      cause: 'hit-limit',
      status: 'Timeout',
    })
  })

  it('proves nothing with stray errors the dry run already had', async () => {
    let { state } = await apply(
      {
        onDry: result => ({
          ...result,
          tests: result.tests.map(test =>
            test.id === 'a1' ?
              {
                ...test,
                tries: test.tries.map(facts => ({
                  ...facts,
                  strays: ['stray'],
                })),
              }
            : test,
          ),
          files: result.files.map(file => ({ ...file, errors: ['outside'] })),
        }),
        tests: [
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a2' },
        ],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test =>
            test.test === 'a1' ? { ...test, strays: ['stray'] } : test,
          ),
          strays: ['outside'],
        }),
      },
    )

    expect(state.mutants.get('m1')).toMatchObject({
      survived: true,
      verdict: null,
    })
  })

  it('takes a stray error for a kill, which waits for a rerun, only once the mutant was reached', async () => {
    let { state, next } = await apply(
      {
        tests: [
          { file: '/t/a.test.ts', id: 'a1' },
          { covers: ['early', 'late'], file: '/t/a.test.ts', id: 'a2' },
        ],
      },
      ['early', 'late'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test =>
            test.test === 'a1' || facts.unit === 1 ?
              { ...test, strays: [`${test.test} stray`] }
            : test,
          ),
        }),
      },
    )

    expect(state.mutants.get('early')).toMatchObject({
      survived: true,
      verdict: null,
    })
    expect(state.mutants.get('late')!.verdict).toBeNull()
    expect(next).toStrictEqual([
      {
        kills: [
          {
            file: '/t/a.test.ts',
            cause: 'stray-error',
            message: 'a2 stray',
            status: 'Killed',
            test: 'a2',
          },
        ],
        file: '/t/a.test.ts',
        confirming: false,
        crashed: false,
        retried: false,
        mutant: 'late',
        raised: false,
      },
    ])
  })

  it('takes a failed test of a static mutant that loading reached for a kill, which waits for a rerun', async () => {
    let { state, next } = await apply(
      {
        files: [{ file: '/t/a.test.ts', loadCovers: ['m1'] }],
        tests: [{ file: '/t/a.test.ts', id: 'a1' }],
      },
      ['m1'],
      {
        change: facts => ({
          ...facts,
          tests: facts.tests.map(test => ({
            ...test,
            message: 'expected 1 to be 2',
            failed: true,
          })),
        }),
      },
    )

    expect(state.mutants.get('m1')!.verdict).toBeNull()
    expect(next).toStrictEqual([
      {
        kills: [
          {
            message: 'expected 1 to be 2',
            file: '/t/a.test.ts',
            cause: 'assertion',
            status: 'Killed',
            test: 'a1',
          },
        ],
        file: '/t/a.test.ts',
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant: 'm1',
      },
    ])
  })

  it('waits to confirm a suite hook that ran out of time', async () => {
    let { state, next } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['slow'], id: 'a1' }] },
      ['slow', 'unreached'],
      {
        change: facts => ({
          ...facts,
          hookError: 'Hook timed out in 519ms.',
          reached: facts.unit === 0,
          timedOut: true,
          tests: [],
        }),
      },
    )

    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: false,
        mutant: 'slow',
        raised: false,
      },
    ])
    expect(state.mutants.get('unreached')).toMatchObject({
      survived: false,
      verdict: null,
    })
  })

  it('makes a suite hook timeout final when the unit confirms one', async () => {
    let { state } = await apply(
      { tests: [{ file: '/t/a.test.ts', covers: ['slow'], id: 'a1' }] },
      ['slow'],
      {
        change: facts => ({
          ...facts,
          hookError: 'Hook timed out in 519ms.',
          timedOut: true,
          reached: true,
          tests: [],
        }),
        request: { confirming: true },
      },
    )

    expect(state.mutants.get('slow')!.verdict).toStrictEqual({
      message: 'Hook timed out in 519ms.',
      file: '/t/a.test.ts',
      cause: 'time-limit',
      status: 'Timeout',
      test: null,
    })
  })

  it('takes a suite hook error for a kill, which waits for a rerun, once the unit reached the mutant', async () => {
    let { state, next } = await apply(
      {
        tests: [
          { covers: ['spoils', 'elsewhere'], file: '/t/a.test.ts', id: 'a1' },
        ],
        files: [{ hookKills: ['spoils', 'unreached'], file: '/t/a.test.ts' }],
      },
      ['spoils', 'unreached'],
    )

    expect(state.mutants.get('spoils')!.verdict).toBeNull()
    expect(next).toStrictEqual([
      {
        kills: [
          {
            file: '/t/a.test.ts',
            message: 'hook boom',
            cause: 'hook-error',
            status: 'Killed',
            test: null,
          },
        ],
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'spoils',
        crashed: false,
        retried: false,
        raised: false,
      },
    ])
    expect(state.mutants.get('unreached')).toMatchObject({
      survived: false,
      verdict: null,
    })
  })

  it('takes a load error for a kill, which waits for a rerun, once the unit reached the mutant or the mutant is static, otherwise runs the unit once more, and gives the cache no kill', async () => {
    let recordUnit = vi.fn<RunCache['recordUnit']>()
    let { state, next } = await apply(
      {
        tests: [
          {
            covers: ['reached', 'static', 'unreached'],
            file: '/t/a.test.ts',
            id: 'a1',
          },
          { file: '/t/b.test.ts', id: 'b1' },
        ],
        files: [
          {
            loadKills: ['reached', 'static', 'unreached'],
            file: '/t/a.test.ts',
          },
          { loadCovers: ['static'], file: '/t/b.test.ts' },
        ],
      },
      ['reached', 'static', 'unreached'],
      {
        change: facts =>
          facts.unit === 0 ? { ...facts, reached: true } : facts,
        cache: createFakeCache({ recordUnit }),
      },
    )
    let kill = {
      file: '/t/a.test.ts',
      message: 'load boom',
      cause: 'load-error',
      status: 'Killed',
      test: null,
    }

    expect(state.mutants.get('reached')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(state.mutants.get('static')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      verdict: null,
    })
    expect(state.mutants.get('unreached')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'retrying']]),
      survived: false,
      verdict: null,
    })
    expect(next).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'reached',
        crashed: false,
        retried: false,
        raised: false,
        kills: [kill],
      },
      {
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'static',
        crashed: false,
        retried: false,
        raised: false,
        kills: [kill],
      },
      {
        file: '/t/a.test.ts',
        mutant: 'unreached',
        inconclusive: true,
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
      },
    ])
    expect(
      recordUnit.mock.calls.map(([mutant, , { verdict }]) => [
        mutant.mutant.id,
        typeof verdict === 'string' ? verdict : [verdict.status, verdict.cause],
      ]),
    ).toStrictEqual([['unreached', ['Error', null]]])
  })

  it('counts a kill once its rerun fails the same test, with the message of the rerun, and gives the cache only that kill, with no warning', async () => {
    let recordUnit = vi.fn<RunCache['recordUnit']>()
    let { state, next } = await applyRounds(
      { tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }] },
      ['m1'],
      {
        rounds: [
          facts => failTest(facts, 'a1', 'expected 1 to be 2'),
          facts => failTest(facts, 'a1', 'expected 1 to be 3'),
        ],
        cache: createFakeCache({ recordUnit }),
      },
    )
    let repeated = {
      message: 'expected 1 to be 3',
      file: '/t/a.test.ts',
      cause: 'assertion',
      status: 'Killed',
      test: 'a1',
    }

    expect(next).toStrictEqual([
      [
        {
          kills: [{ ...repeated, message: 'expected 1 to be 2' }],
          file: '/t/a.test.ts',
          confirming: false,
          crashed: false,
          retried: false,
          raised: false,
          mutant: 'm1',
        },
      ],
      [],
    ])
    expect(state.mutants.get('m1')).toMatchObject({
      verdict: repeated,
      units: 2,
      tries: 2,
    })
    expect(
      recordUnit.mock.calls.map(([mutant, file, { verdict }]) => [
        mutant.mutant.id,
        file,
        verdict,
      ]),
    ).toStrictEqual([['m1', '/t/a.test.ts', repeated]])
    expect(state.diagnostics).toStrictEqual([])
  })

  it('takes a kill whose rerun passed for no kill, records the reached pass, and warns once, as it does after a rerun that did not reach the mutant, which it does not record', async () => {
    let recordUnit = vi.fn<RunCache['recordUnit']>()
    let { state, next } = await applyRounds(
      {
        tests: [{ file: '/t/a.test.ts', covers: ['m1', 'm2'], id: 'a1' }],
        onDry: nameTests,
      },
      ['m1', 'm2'],
      {
        rounds: [
          facts => failTest(facts, 'a1', 'expected 1 to be 2'),
          (facts, mutant) =>
            mutant === 'm1' ? facts : (
              {
                ...facts,
                tests: facts.tests.map(test => ({ ...test, reached: false })),
                reached: false,
              }
            ),
        ],
        cache: createFakeCache({ recordUnit }),
      },
    )
    let kill = {
      message: 'expected 1 to be 2',
      file: '/t/a.test.ts',
      cause: 'assertion',
      status: 'Killed',
      test: 'a1',
    }

    expect(next).toStrictEqual([
      ['m1', 'm2'].map(mutant => ({
        file: '/t/a.test.ts',
        confirming: false,
        crashed: false,
        retried: false,
        kills: [kill],
        raised: false,
        mutant,
      })),
      [],
    ])
    expect(state.mutants.get('m1')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'none']]),
      survived: true,
      verdict: null,
      units: 2,
    })
    expect(state.mutants.get('m2')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'none']]),
      survived: false,
      verdict: null,
      units: 2,
    })
    expect(
      ['m1', 'm2'].map(id => getFinalStatus(state.mutants.get(id)!)),
    ).toStrictEqual(['Survived', 'NoCoverage'])
    expect(
      recordUnit.mock.calls.map(([mutant, file, { verdict }]) => [
        mutant.mutant.id,
        file,
        verdict,
      ]),
    ).toStrictEqual([['m1', '/t/a.test.ts', 'survived']])
    expect(state.diagnostics).toStrictEqual(
      ['m1', 'm2'].map(mutant => ({
        message: `The test file t/a.test.ts failed with mutant ${mutant} and passed when it ran again, so the failure did not count: "named a1" expected 1 to be 2`,
        code: 'unconfirmed-kill',
        file: 't/a.test.ts',
        severity: 'warning',
        column: null,
        line: null,
      })),
    )
  })

  it('runs a third unit after a rerun that failed another test, counts its kill whatever test it names, and names both failures when the third unit passes', async () => {
    let { state, next } = await applyRounds(
      {
        tests: ['a1', 'a2', 'a3'].map(id => ({
          covers: ['m1', 'm2'],
          file: '/t/a.test.ts',
          id,
        })),
        onDry: nameTests,
      },
      ['m1', 'm2'],
      {
        rounds: [
          facts => failTest(facts, 'a1', 'expected 1 to be 2'),
          facts => failTest(facts, 'a2', 'expected 3 to be 4'),
          (facts, mutant) =>
            mutant === 'm1' ?
              failTest(facts, 'a3', 'expected 5 to be 6')
            : facts,
        ],
      },
    )
    let first = {
      message: 'expected 1 to be 2',
      file: '/t/a.test.ts',
      cause: 'assertion',
      status: 'Killed',
      test: 'a1',
    }
    let second = { ...first, message: 'expected 3 to be 4', test: 'a2' }
    /**
     * Lists the rerun of each mutant with the kills that wait.
     *
     * @param kills - Kills of the earlier units.
     * @returns One request per mutant.
     */
    function rerun(kills: unknown[]): unknown[] {
      return ['m1', 'm2'].map(mutant => ({
        file: '/t/a.test.ts',
        confirming: false,
        crashed: false,
        retried: false,
        raised: false,
        mutant,
        kills,
      }))
    }

    expect(next).toStrictEqual([rerun([first]), rerun([first, second]), []])
    expect(state.mutants.get('m1')!.verdict).toStrictEqual({
      ...first,
      message: 'expected 5 to be 6',
      test: 'a3',
    })
    expect(state.mutants.get('m2')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'none']]),
      survived: true,
      verdict: null,
    })
    expect(state.diagnostics).toStrictEqual([
      {
        message:
          'The test file t/a.test.ts failed with mutant m2 twice and passed when it ran again, so the failures did not count: "named a1" expected 1 to be 2; "named a2" expected 3 to be 4',
        code: 'unconfirmed-kill',
        file: 't/a.test.ts',
        severity: 'warning',
        column: null,
        line: null,
      },
    ])
  })

  it('keeps the doubled time of a timeout confirmation for the rerun of a kill in it, and decides a timeout or a crash after a kill by their own rules, with no warning', async () => {
    /**
     * Makes every test of a unit run out of time after it reached the mutant.
     *
     * @param facts - Facts of a unit.
     * @returns The facts of the unit with its tries timed out.
     */
    function stallTests(facts: IsolatedFacts): IsolatedFacts {
      return {
        ...facts,
        tests: facts.tests.map(test => ({ ...test, timedOut: true })),
      }
    }
    /**
     * Fails `a1` again with `m1`, times out with `m2` and crashes with `m3`.
     *
     * @param facts - Facts of a unit.
     * @param mutant - Id of the mutant of the unit.
     * @returns The changed facts.
     */
    function repeat(facts: IsolatedFacts, mutant: string): IsolatedFacts {
      if (mutant === 'm1') {
        return failTest(facts, 'a1', 'expected 1 to be 2')
      }
      return mutant === 'm2' ?
          stallTests(facts)
        : { ...facts, incomplete: 'crash' }
    }
    let { state, plans, next } = await applyRounds(
      {
        tests: [{ covers: ['m1', 'm2', 'm3'], file: '/t/a.test.ts', id: 'a1' }],
      },
      ['m1', 'm2', 'm3'],
      {
        rounds: [
          (facts, mutant) =>
            mutant === 'm1' ?
              stallTests(facts)
            : failTest(facts, 'a1', 'expected 1 to be 2'),
          repeat,
          repeat,
        ],
      },
    )
    let kill = {
      message: 'expected 1 to be 2',
      file: '/t/a.test.ts',
      cause: 'assertion',
      status: 'Killed',
      test: 'a1',
    }

    expect(
      plans.map(plan =>
        plan.units.map(unit => [unit.mutant, unit.limits.timeout]),
      ),
    ).toStrictEqual([
      [
        ['m1', 503],
        ['m2', 503],
        ['m3', 503],
      ],
      [
        ['m1', 1006],
        ['m2', 503],
        ['m3', 503],
      ],
      [
        ['m1', 1006],
        ['m2', 1006],
        ['m3', 503],
      ],
    ])
    expect(next[1]).toStrictEqual([
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: false,
        kills: [kill],
        raised: false,
        mutant: 'm1',
      },
      {
        file: '/t/a.test.ts',
        confirming: true,
        crashed: false,
        retried: false,
        kills: [kill],
        raised: false,
        mutant: 'm2',
      },
      {
        file: '/t/a.test.ts',
        confirming: false,
        retried: false,
        kills: [kill],
        crashed: true,
        raised: false,
        mutant: 'm3',
      },
    ])
    expect(next[2]).toStrictEqual([])
    expect(
      ['m1', 'm2', 'm3'].map(id => state.mutants.get(id)!.verdict),
    ).toStrictEqual([
      kill,
      {
        file: '/t/a.test.ts',
        cause: 'time-limit',
        status: 'Timeout',
        message: null,
        test: 'a1',
      },
      {
        file: '/t/a.test.ts',
        status: 'Killed',
        cause: 'crash',
        message: null,
        test: null,
      },
    ])
    expect(state.diagnostics).toStrictEqual([])
  })

  it('keeps a kill waiting through a lost rerun and gives Error with a warning that names the kill when the retry is lost too, as it gives Error, tests-stopped-early and that warning after a second inconclusive unit', async () => {
    let world: FakeWorld = {
      tests: [{ file: '/t/a.test.ts', covers: ['m1', 'm2'], id: 'a1' }],
      onDry: nameTests,
    }
    /**
     * Loses the unit of `m1` and ends that of `m2` as after a suite hook that
     * failed before any test ran.
     *
     * @param facts - Facts of a unit.
     * @param mutant - Id of the mutant of the unit.
     * @returns The changed facts.
     */
    function stop(facts: IsolatedFacts, mutant: string): IsolatedFacts {
      return mutant === 'm1' ?
          { ...facts, unit: -1 }
        : { ...facts, hookError: 'hook boom', reached: false, tests: [] }
    }
    let rounds = [
      (facts: IsolatedFacts) => failTest(facts, 'a1', 'expected 1 to be 2'),
      stop,
      stop,
    ]
    let held = await applyRounds(world, ['m1', 'm2'], {
      rounds: rounds.slice(0, 2),
    })
    let ended = await applyRounds(world, ['m1', 'm2'], { rounds })
    let kill = {
      message: 'expected 1 to be 2',
      file: '/t/a.test.ts',
      cause: 'assertion',
      status: 'Killed',
      test: 'a1',
    }
    let stopped =
      '1 test in t/a.test.ts that reaches this mutant did not run: hook boom'

    expect(held.next[1]).toStrictEqual([
      {
        file: '/t/a.test.ts',
        inconclusive: true,
        confirming: false,
        crashed: false,
        retried: false,
        kills: [kill],
        raised: false,
        mutant: 'm2',
      },
      {
        file: '/t/a.test.ts',
        confirming: false,
        crashed: false,
        kills: [kill],
        retried: true,
        raised: false,
        mutant: 'm1',
      },
    ])
    expect(
      ['m1', 'm2'].map(id =>
        held.state.mutants.get(id)!.evidence.get('/t/a.test.ts'),
      ),
    ).toStrictEqual(['confirming', 'confirming'])
    expect(held.state.diagnostics).toStrictEqual([])
    expect(ended.next[2]).toStrictEqual([])
    expect(
      ['m1', 'm2'].map(id => ended.state.mutants.get(id)!.verdict),
    ).toStrictEqual([
      {
        message: UNREPORTED,
        status: 'Error',
        cause: null,
        file: null,
        test: null,
      },
      {
        message: stopped,
        status: 'Error',
        cause: null,
        file: null,
        test: null,
      },
    ])
    expect(ended.state.diagnostics).toHaveLength(3)
    expect(ended.state.diagnostics).toStrictEqual(
      expect.arrayContaining([
        {
          message: `The test file t/a.test.ts gave mutant m2 no verdict in two runs. ${stopped}`,
          code: 'tests-stopped-early',
          file: 't/a.test.ts',
          severity: 'warning',
          column: null,
          line: null,
        },
        ...['m1', 'm2'].map(mutant => ({
          message: `The test file t/a.test.ts failed with mutant ${mutant} and gave no result when it ran again, so the failure did not count: "named a1" expected 1 to be 2`,
          code: 'unconfirmed-kill',
          file: 't/a.test.ts',
          severity: 'warning',
          column: null,
          line: null,
        })),
      ]),
    )
  })

  it('holds back the kill of a later file while the kill of an earlier file waits for its rerun, and takes it once the rerun passes', async () => {
    let { session, state } = await createTestRun(
      {
        tests: [
          {
            kills: { m1: 'expected 1 to be 2' },
            file: '/t/a.test.ts',
            covers: ['m1'],
            id: 'a1',
          },
          {
            kills: { m1: 'expected 3 to be 4' },
            file: '/t/b.test.ts',
            covers: ['m1'],
            id: 'b1',
          },
        ],
      },
      { mutants: ['m1'], isolate: true },
    )
    let mutant = state.mutants.get('m1')!
    let later: MutantVerdict = {
      message: 'expected 3 to be 4',
      file: '/t/b.test.ts',
      cause: 'assertion',
      status: 'Killed',
      test: 'b1',
    }
    let requests: IsolatedRequest[] = mutant.files.splice(0).map(file => ({
      ...(file === '/t/b.test.ts' && { kills: [later] }),
      confirming: false,
      crashed: false,
      retried: false,
      raised: false,
      mutant: 'm1',
      file,
    }))
    let plan = planIsolated(state, requests)
    let result = await session.runIsolated(plan)

    let next = applyIsolatedResult(state, { requests, plan }, result)

    expect(requests.map(request => request.file)).toStrictEqual([
      '/t/a.test.ts',
      '/t/b.test.ts',
    ])
    expect(mutant.verdict).toBeNull()
    expect(mutant.evidence.get('/t/a.test.ts')).toBe('confirming')
    expect(mutant.evidence.get('/t/b.test.ts')).toStrictEqual(later)

    let rerun = planIsolated(state, next)
    let passed = await session.runIsolated(rerun)
    applyIsolatedResult(
      state,
      { requests: next, plan: rerun },
      {
        units: passed.units.map(facts => ({
          ...facts,
          tests: facts.tests.map(test => ({
            ...test,
            failed: false,
            message: null,
          })),
        })),
      },
    )

    expect(mutant.verdict).toStrictEqual(later)
    expect(state.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual([
      'unconfirmed-kill',
    ])
  })

  it('names a failure outside tests by its message, and a test the dry run did not have by its id, in the warning of a kill that did not count', async () => {
    let { state } = await applyRounds(
      {
        tests: [{ file: '/t/a.test.ts', covers: ['m1', 'm2'], id: 'a1' }],
        onDry: nameTests,
      },
      ['m1', 'm2'],
      {
        rounds: [
          (facts, mutant) =>
            mutant === 'm1' ?
              { ...facts, hookError: 'hook boom' }
            : {
                ...facts,
                tests: facts.tests.map(test => ({
                  ...test,
                  message: 'expected 1 to be 2',
                  test: 'a1 at 12:00',
                  failed: true,
                })),
              },
          facts => facts,
        ],
      },
    )

    expect(
      state.diagnostics.map(diagnostic => diagnostic.message),
    ).toStrictEqual([
      'The test file t/a.test.ts failed with mutant m1 and passed when it ran again, so the failure did not count: hook boom',
      'The test file t/a.test.ts failed with mutant m2 and passed when it ran again, so the failure did not count: "a1 at 12:00" expected 1 to be 2',
    ])
  })

  it('leaves a lost unit of a mutant that a kill decided in the same run without a verdict or a warning, though its own kill waited', async () => {
    let { session, state } = await createTestRun(
      {
        tests: [
          {
            kills: { m1: 'expected 1 to be 2' },
            file: '/t/a.test.ts',
            covers: ['m1'],
            id: 'a1',
          },
          {
            kills: { m1: 'expected 3 to be 4' },
            file: '/t/b.test.ts',
            covers: ['m1'],
            id: 'b1',
          },
        ],
      },
      { mutants: ['m1'], isolate: true },
    )
    let mutant = state.mutants.get('m1')!
    let kills: Record<string, MutantVerdict> = {
      '/t/a.test.ts': {
        message: 'expected 1 to be 2',
        file: '/t/a.test.ts',
        cause: 'assertion',
        status: 'Killed',
        test: 'a1',
      },
      '/t/b.test.ts': {
        message: 'expected 3 to be 4',
        file: '/t/b.test.ts',
        cause: 'assertion',
        status: 'Killed',
        test: 'b1',
      },
    }
    let requests: IsolatedRequest[] = mutant.files.splice(0).map(file => ({
      kills: [kills[file]!],
      confirming: false,
      crashed: false,
      retried: true,
      raised: false,
      mutant: 'm1',
      file,
    }))
    let plan = planIsolated(state, requests)
    let result = await session.runIsolated(plan)

    let next = applyIsolatedResult(
      state,
      { requests, plan },
      { units: result.units.slice(0, 1) },
    )

    expect(requests.map(request => request.file)).toStrictEqual([
      '/t/a.test.ts',
      '/t/b.test.ts',
    ])
    expect(next).toStrictEqual([])
    expect(mutant.verdict).toStrictEqual(kills['/t/a.test.ts'])
    expect(mutant.evidence.has('/t/b.test.ts')).toBe(false)
    expect(state.diagnostics).toStrictEqual([])
  })
})
