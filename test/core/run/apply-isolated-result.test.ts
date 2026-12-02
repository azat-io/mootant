import { describe, expect, it, vi } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { IsolatedRequest } from '../../../types/run/run-state'
import type { FakeWorld } from '../../helpers/create-fake-adapter'
import type { TryFacts } from '../../../types/adapter/try-facts'
import type { RunCache } from '../../../types/cache/run-cache'

import { createHitLimitError } from '../../../core/runtime/create-hit-limit-error'
import { applyIsolatedResult } from '../../../core/run/apply-isolated-result'
import { createFakeCache } from '../../helpers/create-fake-cache'
import { planIsolated } from '../../../core/run/plan-isolated'
import { createTestRun } from '../../helpers/create-test-run'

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

describe('applyIsolatedResult', () => {
  it('kills on failures, load errors and stray errors, runs a crashed unit once more, and costs units with their start', async () => {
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
        file: '/t/a.test.ts',
        confirming: false,
        mutant: 'crash',
        retried: false,
        crashed: true,
        raised: false,
      },
    ])
    expect(state.mutants.get('failed')).toMatchObject({
      verdict: {
        message: 'expected 1 to be 2',
        file: '/t/a.test.ts',
        cause: 'assertion',
        status: 'Killed',
        test: 'a2',
      },
      unitDuration: 124,
      duration: 4,
      units: 1,
      tries: 1,
    })
    expect(state.mutants.get('loading')!.verdict).toStrictEqual({
      file: '/t/a.test.ts',
      message: 'load boom',
      cause: 'load-error',
      status: 'Killed',
      test: null,
    })
    expect(state.mutants.get('crash')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'confirming']]),
      survived: false,
      verdict: null,
      units: 1,
      tries: 1,
    })
    expect(state.mutants.get('stray')!.verdict).toMatchObject({
      cause: 'stray-error',
      message: 'late boom',
      status: 'Killed',
    })
    expect(state.mutants.get('passed')).toMatchObject({
      survived: true,
      verdict: null,
    })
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

  it('gives the cache final evidence only, not a timeout that waits for its confirmation', async () => {
    let world: FakeWorld = {
      tests: [
        {
          covers: ['looped', 'passed', 'late'],
          file: '/t/a.test.ts',
          loops: ['looped'],
          id: 'a1',
        },
        { file: '/t/a.test.ts', covers: ['lost'], id: 'a2' },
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
      await apply(world, ['looped', 'passed', 'late', 'lost', 'unreached'], {
        ...options,
        cache: createFakeCache({ recordUnit }),
      })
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

  it('keeps the kill of the first file when later units of the run pass or go missing', async () => {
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

    expect(next).toStrictEqual([])
    expect(state.mutants.get('m1')).toMatchObject({
      verdict: { status: 'Killed', test: 'a1' },
      units: 2,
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

    expect(next).toStrictEqual([{ ...requests[0], retried: true }])
    expect(mutant.verdict).toBeNull()
    expect(mutant.evidence.get('/t/a.test.ts')).toBe('retrying')

    let retry = planIsolated(state, next)
    let retried = await session.runIsolated(retry)
    let confirming = applyIsolatedResult(
      state,
      { requests: next, plan: retry },
      {
        units: retried.units.map(facts => ({
          ...facts,
          hits: facts.hits + 1_000_000,
        })),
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

  it('kills on a stray error only once the mutant was reached', async () => {
    let { state } = await apply(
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
    expect(state.mutants.get('late')!.verdict).toStrictEqual({
      file: '/t/a.test.ts',
      cause: 'stray-error',
      message: 'a2 stray',
      status: 'Killed',
      test: 'a2',
    })
  })

  it('kills a static mutant in a test that ran after loading reached it', async () => {
    let { state } = await apply(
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

    expect(state.mutants.get('m1')!.verdict).toMatchObject({
      message: 'expected 1 to be 2',
      cause: 'assertion',
      status: 'Killed',
      test: 'a1',
    })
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

  it('kills on a suite hook error once the unit reached the mutant', async () => {
    let { state } = await apply(
      {
        tests: [
          { covers: ['spoils', 'elsewhere'], file: '/t/a.test.ts', id: 'a1' },
        ],
        files: [{ hookKills: ['spoils', 'unreached'], file: '/t/a.test.ts' }],
      },
      ['spoils', 'unreached'],
    )

    expect(state.mutants.get('spoils')!.verdict).toStrictEqual({
      file: '/t/a.test.ts',
      message: 'hook boom',
      cause: 'hook-error',
      status: 'Killed',
      test: null,
    })
    expect(state.mutants.get('unreached')).toMatchObject({
      survived: false,
      verdict: null,
    })
  })

  it('kills on a load error once the unit reached the mutant or the mutant is static, and otherwise runs the unit once more and gives the cache no kill', async () => {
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

    expect(state.mutants.get('reached')!.verdict).toStrictEqual(kill)
    expect(state.mutants.get('static')!.verdict).toStrictEqual(kill)
    expect(state.mutants.get('unreached')).toMatchObject({
      evidence: new Map([['/t/a.test.ts', 'retrying']]),
      survived: false,
      verdict: null,
    })
    expect(next).toStrictEqual([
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
    ).toStrictEqual([
      ['reached', ['Killed', 'load-error']],
      ['static', ['Killed', 'load-error']],
      ['unreached', ['Error', null]],
    ])
  })
})
