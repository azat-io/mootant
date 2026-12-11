import { describe, expect, it } from 'vitest'

import type { IsolatedFacts } from '../../../types/adapter/isolated-result'
import type { FakeWorld } from '../../helpers/create-fake-adapter'
import type { RunEvent } from '../../../types/run/run-event'

import { createHitLimitError } from '../../../core/runtime/create-hit-limit-error'
import { previewIsolatedUnit } from '../../../core/run/preview-isolated-unit'
import { runIsolatedRounds } from '../../../core/run/run-isolated-rounds'
import { getFinalStatus } from '../../../core/run/get-final-status'
import { createTestRun } from '../../helpers/create-test-run'

/**
 * Tests of a project where `a1` never reaches mutant `m` and `a2` reaches and
 * kills it, both in `/t/a.test.ts`, the test file named after the module, which
 * runs first, while `b1` in `/t/b.test.ts` reaches the mutant and checks
 * nothing.
 */
const STOPPED_TESTS: FakeWorld['tests'] = [
  { file: '/t/a.test.ts', id: 'a1' },
  {
    kills: { m: 'expected 2 to be 5' },
    file: '/t/a.test.ts',
    covers: ['m'],
    id: 'a2',
  },
  { file: '/t/b.test.ts', covers: ['m'], id: 'b1' },
]

/**
 * Changes what the units of `/t/a.test.ts` report in the given isolated runs,
 * as something that has nothing to do with the mutant would.
 *
 * @param calls - Numbers of the isolated runs to change, from 1.
 * @param change - What such a unit reports instead.
 * @returns Hook of the simulated project.
 */
function spoilFile(
  calls: number[],
  change: (facts: IsolatedFacts) => IsolatedFacts,
): NonNullable<FakeWorld['onIsolated']> {
  return (result, plan, call) => ({
    units: result.units.map(facts =>
      calls.includes(call) && plan.units[facts.unit]!.file === '/t/a.test.ts' ?
        change(facts)
      : facts,
    ),
  })
}

/**
 * Makes a unit end as after a suite hook that failed before any test ran.
 *
 * @param facts - Facts of a unit.
 * @returns The facts of the unit with its tests skipped.
 */
function failHook(facts: IsolatedFacts): IsolatedFacts {
  return {
    ...facts,
    hookError: 'listen EADDRINUSE: address already in use :::4000',
    reached: false,
    tests: [],
  }
}

/**
 * Makes a unit end as after its test file failed to load before anything
 * reached the mutant, as when a service it connects to while loading is down.
 *
 * @param facts - Facts of a unit.
 * @returns The facts of the unit with its tests not run.
 */
function failLoad(facts: IsolatedFacts): IsolatedFacts {
  return {
    ...facts,
    loadError: 'connect ECONNREFUSED 127.0.0.1:5432',
    reached: false,
    tests: [],
  }
}

describe('runIsolatedRounds', () => {
  it('runs the files of a mutant in order and takes the first kill once its rerun repeats it', async () => {
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          {
            covers: ['early', 'late'],
            kills: { early: 'boom' },
            file: '/t/a.test.ts',
            id: 'a1',
          },
          {
            covers: ['early', 'late'],
            kills: { late: 'boom' },
            file: '/t/b.test.ts',
            duration: 5,
            id: 'b1',
          },
          { file: '/t/c.test.ts', covers: ['late'], duration: 9, id: 'c1' },
        ],
      },
      { mutants: ['early', 'late', 'none'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => [unit.mutant, unit.file]),
      ),
    ).toStrictEqual([
      [
        ['early', '/t/a.test.ts'],
        ['late', '/t/a.test.ts'],
      ],
      [
        ['early', '/t/a.test.ts'],
        ['late', '/t/b.test.ts'],
      ],
      [['late', '/t/b.test.ts']],
    ])
    expect(state.runs).toStrictEqual({ isolated: 3 })
    expect(state.mutants.get('early')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'a1',
    })
    expect(state.mutants.get('late')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'b1',
    })
  })

  it('doubles the files of each round after the second and runs every file of a survivor', async () => {
    let files = ['b', 'c', 'd', 'e', 'f', 'g', 'h']
    let { session, state, fake } = await createTestRun(
      {
        tests: files.map((name, index) => ({
          kills: name === 'e' ? { killed: 'boom' } : undefined,
          covers: ['kept', 'killed'],
          file: `/t/${name}.test.ts`,
          duration: index,
          id: name,
        })),
      },
      { mutants: ['kept', 'killed'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => `${unit.mutant} ${unit.file.slice(3, 4)}`),
      ),
    ).toStrictEqual([
      ['kept b', 'killed b'],
      ['kept c', 'killed c'],
      ['kept d', 'kept e', 'killed d', 'killed e'],
      ['killed e', 'kept f', 'kept g', 'kept h'],
    ])
    expect(state.mutants.get('killed')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'e',
    })
    expect(state.mutants.get('kept')).toMatchObject({
      survived: true,
      verdict: null,
      units: 7,
    })
  })

  it('confirms a hit limit once with factor × floor more evaluations, however long the tests took', async () => {
    let stopped = createHitLimitError('m', 200_000).message
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          {
            kills: { looped: stopped },
            covers: ['hot', 'looped'],
            file: '/t/a.test.ts',
            loops: ['looped'],
            duration: 1000,
            hot: ['hot'],
            id: 'a1',
          },
        ],
        files: [{ file: '/t/a.test.ts', loadDuration: 10 }],
      },
      { mutants: ['hot', 'looped'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    /**
     * The test spends its second, as in a slow hook, without evaluating a site,
     * which leaves the room of the confirmation as it is.
     */
    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => [unit.mutant, unit.limits]),
      ),
    ).toStrictEqual([
      [
        ['hot', { timeout: 280 + 3250, hitLimit: 200_000 }],
        ['looped', { timeout: 280 + 3250, hitLimit: 200_000 }],
      ],
      [
        [
          'hot',
          {
            hitLimit: 200_000 + 100 * 100_000,
            timeout: 2 * (280 + 3250),
          },
        ],
        [
          'looped',
          {
            hitLimit: 200_000 + 100 * 100_000,
            timeout: 2 * (280 + 3250),
          },
        ],
      ],
    ])
    expect(state.runs).toStrictEqual({ isolated: 2 })
    expect(state.mutants.get('hot')).toMatchObject({
      survived: true,
      verdict: null,
      units: 2,
    })
    expect(state.mutants.get('looped')!.verdict).toMatchObject({
      cause: 'hit-limit',
      status: 'Timeout',
      message: stopped,
      test: 'a1',
    })
  })

  it('confirms a hit limit that the confirmation of a timer went over, with the raised limit', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, _plan, call) =>
          call === 1 ? result : (
            {
              units: result.units.map(facts => ({
                ...facts,
                tests: facts.tests.map(test => ({
                  ...test,
                  hits: 1_000_000,
                  timedOut: false,
                })),
                hits: 1_000_000,
              })),
            }
          ),
        tests: [
          { file: '/t/a.test.ts', covers: ['late'], hangs: ['late'], id: 'a1' },
        ],
      },
      { mutants: ['late'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    /**
     * Its doubled time lets the test reach hot code past its wait.
     */
    expect(
      fake.calls.isolated.map(plan => plan.units.map(unit => unit.limits)),
    ).toStrictEqual([
      [{ hitLimit: 200_000, timeout: 503 }],
      [{ hitLimit: 200_000, timeout: 1006 }],
      [{ hitLimit: 200_000 + 100 * 100_000, timeout: 1006 }],
    ])
    expect(state.mutants.get('late')).toMatchObject({
      survived: true,
      verdict: null,
      units: 3,
    })
  })

  it('does nothing without isolated mutants', async () => {
    let { session, state, fake } = await createTestRun(
      { tests: [{ file: '/t/a.test.ts', covers: ['m1'], id: 'a1' }] },
      { mutants: ['m1'] },
    )

    await runIsolatedRounds(session, state)

    expect(fake.calls.isolated).toStrictEqual([])
    expect(state.runs).toStrictEqual({})
  })

  it('retries and confirms in later runs and gives up after the last', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, plan) => ({
          units: result.units
            .filter(facts => plan.units[facts.unit]!.mutant !== 'lost')
            .map(facts =>
              plan.units[facts.unit]!.mutant === 'hung' ?
                { ...facts, incomplete: 'hang' as const }
              : facts,
            ),
        }),
        tests: [
          { covers: ['hung', 'lost'], file: '/t/a.test.ts', id: 'a1' },
          { file: '/t/b.test.ts', covers: ['hung'], duration: 3, id: 'b1' },
        ],
      },
      { mutants: ['hung', 'lost'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => [unit.mutant, unit.file]),
      ),
    ).toStrictEqual([
      [
        ['hung', '/t/a.test.ts'],
        ['lost', '/t/a.test.ts'],
      ],
      [
        ['hung', '/t/a.test.ts'],
        ['lost', '/t/a.test.ts'],
      ],
    ])
    expect(state.mutants.get('hung')!.verdict).toMatchObject({
      status: 'Timeout',
      cause: 'hang',
    })
    expect(state.mutants.get('lost')!.verdict).toMatchObject({
      message: 'The test runner did not report this mutant.',
      status: 'Error',
    })
  })

  it('tells at the start of each round how many of its mutants confirm a timeout, run again after a lost result or a kill, or run with more test files', async () => {
    let { session, state } = await createTestRun(
      {
        onIsolated: (result, plan, call) => ({
          units: result.units
            .filter(facts => plan.units[facts.unit]!.mutant !== 'lost')
            .map(facts => {
              let { mutant } = plan.units[facts.unit]!
              if (mutant === 'hung') {
                return { ...facts, incomplete: 'hang' as const }
              }
              return mutant === 'slow' && call === 1 ?
                  {
                    ...facts,
                    tests: facts.tests.map(test => ({
                      ...test,
                      timedOut: true,
                    })),
                  }
                : facts
            }),
        }),
        tests: [
          {
            covers: ['hung', 'lost', 'kept', 'killed', 'slow'],
            kills: { killed: 'boom', slow: 'boom' },
            file: '/t/a.test.ts',
            id: 'a1',
          },
          { file: '/t/b.test.ts', covers: ['kept'], id: 'b1' },
        ],
      },
      { mutants: ['hung', 'lost', 'kept', 'killed', 'slow'], isolate: true },
    )
    let starts: unknown[] = []
    state.report = event => {
      if (event.kind === 'run-start') {
        let { confirming, survivors, retrying, mutants, round } = event
        starts.push({ confirming, survivors, retrying, mutants, round })
      }
    }

    await runIsolatedRounds(session, state)

    expect(starts).toStrictEqual([
      { confirming: 0, survivors: 0, retrying: 0, mutants: 5, round: 1 },
      { confirming: 2, survivors: 1, retrying: 2, mutants: 5, round: 2 },
      { confirming: 1, survivors: 0, retrying: 0, mutants: 1, round: 3 },
    ])
    expect(
      ['killed', 'slow'].map(id => getFinalStatus(state.mutants.get(id)!)),
    ).toStrictEqual(['Killed', 'Killed'])
  })

  it('gives every unit a serial chain of its own only with parallel units', async () => {
    /**
     * Runs the rounds of three mutants that one test file covers and lists the
     * chains of each round as it starts.
     *
     * @param parallelUnits - Whether units of one test file run at once.
     * @returns Chains of the units of each round.
     */
    async function listChains(parallelUnits: boolean): Promise<number[][]> {
      let { session, state } = await createTestRun(
        {
          tests: [
            { covers: ['m1', 'm2', 'm3'], file: '/t/a.test.ts', id: 'a1' },
          ],
        },
        { mutants: ['m1', 'm2', 'm3'], isolate: true },
      )
      state.parallelUnits = parallelUnits
      let chains: number[][] = []
      state.report = event => {
        if (event.kind === 'run-start') {
          chains.push(event.chains)
        }
      }
      await runIsolatedRounds(session, state)
      return chains
    }

    await expect(listChains(false)).resolves.toStrictEqual([[0, 0, 0]])
    await expect(listChains(true)).resolves.toStrictEqual([[0, 1, 2]])
  })

  it('counts a mutant of a round once, as it runs again after a lost result rather than with more test files', async () => {
    let calls = 0
    let { session, state } = await createTestRun(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['lost'], id: 'a1' },
          { file: '/t/b.test.ts', covers: ['lost'], id: 'b1' },
        ],
        onIsolated: result => {
          calls += 1
          return calls === 1 ? { units: [] } : result
        },
      },
      { mutants: ['lost'], isolate: true },
    )
    let starts: unknown[] = []
    state.report = event => {
      if (event.kind === 'run-start') {
        let { confirming, survivors, retrying, mutants, round } = event
        starts.push({ confirming, survivors, retrying, mutants, round })
      }
    }

    await runIsolatedRounds(session, state)

    expect(starts).toStrictEqual([
      { confirming: 0, survivors: 0, retrying: 0, mutants: 1, round: 1 },
      { confirming: 0, survivors: 0, retrying: 1, mutants: 1, round: 2 },
    ])
  })

  it('counts the verdicts of the last round without facts of its units', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: result => ({
          units: result.units.map(facts => ({
            ...facts,
            incomplete: 'hang' as const,
          })),
        }),
        tests: [{ file: '/t/a.test.ts', covers: ['hung'], id: 'a1' }],
      },
      { mutants: ['hung'], isolate: true },
    )
    let events: (RunEvent | string)[] = []
    state.report = event => {
      events.push(event.kind === 'run-start' ? `run ${event.round}` : event)
    }
    fake.context!.onUnitEnd = end => {
      previewIsolatedUnit(state, { unit: end!.unit })
    }

    await runIsolatedRounds(session, state)

    expect(events).toStrictEqual([
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 0, error: 0 },
      'run 1',
      'run 2',
      { kind: 'verdicts', survived: 0, timeout: 1, killed: 0, error: 0 },
    ])
  })

  it('confirms a timeout found in a later round in the round after it', async () => {
    let { session, state } = await createTestRun(
      {
        onIsolated: (result, plan, call) => ({
          units: result.units.map(facts =>
            call > 1 && plan.units[facts.unit]!.mutant === 'slow' ?
              { ...facts, incomplete: 'hang' as const }
            : facts,
          ),
        }),
        tests: [
          { covers: ['slow', 'kept'], file: '/t/a.test.ts', id: 'a1' },
          { covers: ['slow', 'kept'], file: '/t/b.test.ts', id: 'b1' },
          { covers: ['slow', 'kept'], file: '/t/c.test.ts', id: 'c1' },
        ],
      },
      { mutants: ['slow', 'kept'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(state.runs).toStrictEqual({ isolated: 3 })
    expect(state.mutants.get('slow')!.verdict).toMatchObject({
      file: '/t/b.test.ts',
      status: 'Timeout',
      cause: 'hang',
    })
    expect(state.mutants.get('kept')).toMatchObject({
      survived: true,
      verdict: null,
      units: 3,
    })
  })

  it('prefers a kill to a file the test runner never reported', async () => {
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
          {
            kills: { m1: 'boom' },
            file: '/t/b.test.ts',
            covers: ['m1'],
            duration: 3,
            id: 'b1',
          },
        ],
        onIsolated: (result, plan) => ({
          units: result.units.filter(
            facts => plan.units[facts.unit]!.file !== '/t/a.test.ts',
          ),
        }),
      },
      { mutants: ['m1'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => unit.file.slice(3, 4)),
      ),
    ).toStrictEqual([['a'], ['a', 'b'], ['b']])
    expect(state.mutants.get('m1')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'b1',
    })
  })

  it('takes the verdict of the first decisive file whatever files ran together', async () => {
    /**
     * Runs a mutant that hangs in `c` and fails in `d`, with `a` and the given
     * extra files passing before them and `f` passing after them.
     *
     * @param extra - Names of extra passing files ordered between `a` and `c`.
     * @param workers - Test files expected to run at once.
     * @returns Final state and the units of every run.
     */
    async function run(
      extra: string[],
      workers: number,
    ): Promise<{ units: string[][]; verdict: unknown }> {
      let names = ['a', ...extra, 'c', 'd', 'f']
      let { session, state, fake } = await createTestRun(
        {
          onIsolated: (result, plan) => ({
            units: result.units.map(facts =>
              plan.units[facts.unit]!.file === '/t/c.test.ts' ?
                { ...facts, incomplete: 'hang' as const }
              : facts,
            ),
          }),
          tests: names.map(name => ({
            kills: name === 'd' ? { m1: 'boom' } : undefined,
            file: `/t/${name}.test.ts`,
            covers: ['m1'],
            id: name,
          })),
        },
        { mutants: ['m1'], isolate: true, workers },
      )
      await runIsolatedRounds(session, state)
      return {
        units: fake.calls.isolated.map(plan =>
          plan.units.map(unit => unit.file.slice(3, 4)),
        ),
        verdict: state.mutants.get('m1')!.verdict,
      }
    }
    let timeout = { file: '/t/c.test.ts', status: 'Timeout', cause: 'hang' }

    let alone = await run([], 4)
    let together = await run(['b'], 1)

    expect(alone.units).toStrictEqual([['a'], ['c'], ['c']])
    expect(together.units).toStrictEqual([['a'], ['b'], ['c', 'd'], ['c', 'd']])
    expect(alone.verdict).toMatchObject(timeout)
    expect(together.verdict).toMatchObject(timeout)
  })

  it('takes a later kill once a timeout is not confirmed', async () => {
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m1'], id: 'a1' },
          { file: '/t/b.test.ts', covers: ['m1'], duration: 1, id: 'b1' },
          {
            kills: { m1: 'boom' },
            file: '/t/c.test.ts',
            covers: ['m1'],
            duration: 2,
            id: 'c1',
          },
        ],
        onIsolated: (result, plan, call) => ({
          units: result.units.map(facts =>
            call === 1 && plan.units[facts.unit]!.file === '/t/a.test.ts' ?
              { ...facts, incomplete: 'hang' as const }
            : facts,
          ),
        }),
      },
      { mutants: ['m1'], isolate: true, workers: 3 },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => unit.file.slice(3, 4)),
      ),
    ).toStrictEqual([['a'], ['a'], ['b', 'c'], ['c']])
    expect(state.mutants.get('m1')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'c1',
    })
  })

  it.each<[string, (facts: IsolatedFacts) => IsolatedFacts]>([
    [
      'its process died after its tests reached the mutant and passed',
      facts => ({ ...facts, incomplete: 'crash' }),
    ],
    [
      'its process died before any test reached the mutant',
      facts => ({ ...facts, incomplete: 'crash', reached: false, tests: [] }),
    ],
    [
      'its test file failed to load before anything reached the mutant',
      failLoad,
    ],
  ])(
    'runs a unit once more when %s, and takes the verdict of that run',
    async (_name, stop) => {
      /**
       * Something else stopped the unit, such as the OOM killer or a service
       * the test file connects to while loading: `c2` reaches the mutant and
       * checks nothing, so a plain run passes.
       */
      let { session, state, fake } = await createTestRun(
        {
          tests: [
            { file: '/t/c.test.ts', id: 'c1' },
            { file: '/t/c.test.ts', covers: ['m'], id: 'c2' },
          ],
          onIsolated: (result, _plan, call) =>
            call === 1 ? { units: result.units.map(stop) } : result,
        },
        { mutants: ['m'], isolate: true },
      )

      await runIsolatedRounds(session, state)

      let mutant = state.mutants.get('m')!

      expect(
        fake.calls.isolated.map(plan => plan.units.map(unit => unit.mutant)),
      ).toStrictEqual([['m'], ['m']])
      expect(mutant).toMatchObject({ survived: true, verdict: null, units: 2 })
      expect(getFinalStatus(mutant)).toBe('Survived')
    },
  )

  it.each<[string, number]>([
    ['', 0],
    [' after the test runner lost its first run', 1],
  ])(
    'kills a mutant whose unit process dies again when it runs once more%s',
    async (_name, lost) => {
      let { session, state, fake } = await createTestRun(
        {
          onIsolated: (result, _plan, call) => ({
            units:
              call <= lost ?
                []
              : result.units.map(facts => ({
                  ...facts,
                  incomplete: 'crash' as const,
                })),
          }),
          tests: [{ file: '/t/a.test.ts', covers: ['m'], id: 'a1' }],
        },
        { mutants: ['m'], isolate: true },
      )

      await runIsolatedRounds(session, state)

      expect(fake.calls.isolated).toHaveLength(2 + lost)
      expect(state.mutants.get('m')!.verdict).toStrictEqual({
        file: '/t/a.test.ts',
        status: 'Killed',
        cause: 'crash',
        message: null,
        test: null,
      })
    },
  )

  it('runs a unit once more when its process died in the retry of a run the test runner lost, and takes the verdict of that run', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, _plan, call) => {
          if (call === 1) {
            return { units: [] }
          }
          return call === 2 ?
              {
                units: result.units.map(facts => ({
                  ...facts,
                  incomplete: 'crash' as const,
                })),
              }
            : result
        },
        tests: [{ file: '/t/a.test.ts', covers: ['m'], id: 'a1' }],
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(fake.calls.isolated).toHaveLength(3)
    expect(state.mutants.get('m')).toMatchObject({
      survived: true,
      verdict: null,
      units: 2,
    })
  })

  it('runs a crashed unit again with its limits as a retry, before any later file of its mutant', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, _plan, call) =>
          call === 1 ?
            {
              units: result.units.map(facts => ({
                ...facts,
                incomplete: 'crash' as const,
              })),
            }
          : result,
        tests: [
          { file: '/t/a.test.ts', covers: ['m'], id: 'a1' },
          { file: '/t/b.test.ts', covers: ['m'], duration: 2, id: 'b1' },
        ],
      },
      { mutants: ['m'], isolate: true },
    )
    let starts: unknown[] = []
    state.report = event => {
      if (event.kind === 'run-start') {
        let { confirming, survivors, retrying, round } = event
        starts.push({ confirming, survivors, retrying, round })
      }
    }

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => [unit.file.slice(3, 4), unit.limits]),
      ),
    ).toStrictEqual([
      [['a', { hitLimit: 200_000, timeout: 503 }]],
      [['a', { hitLimit: 200_000, timeout: 503 }]],
      [['b', { hitLimit: 200_000, timeout: 506 }]],
    ])
    expect(starts).toStrictEqual([
      { confirming: 0, survivors: 0, retrying: 0, round: 1 },
      { confirming: 0, survivors: 0, retrying: 1, round: 2 },
      { confirming: 0, survivors: 1, retrying: 0, round: 3 },
    ])
    expect(state.mutants.get('m')).toMatchObject({
      survived: true,
      verdict: null,
      units: 3,
    })
  })

  it('runs a confirmation whose process died once more with its doubled time, and takes the verdict of that run', async () => {
    /**
     * The first unit ran out of time on a busy machine, and something else
     * killed the process of its confirmation.
     */
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, _plan, call) => ({
          units: result.units.map(facts => {
            if (call === 1) {
              return {
                ...facts,
                tests: facts.tests.map(test => ({ ...test, timedOut: true })),
              }
            }
            return call === 2 ?
                { ...facts, incomplete: 'crash' as const }
              : facts
          }),
        }),
        tests: [{ file: '/t/a.test.ts', covers: ['m'], id: 'a1' }],
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan => plan.units.map(unit => unit.limits)),
    ).toStrictEqual([
      [{ hitLimit: 200_000, timeout: 503 }],
      [{ hitLimit: 200_000, timeout: 1006 }],
      [{ hitLimit: 200_000, timeout: 1006 }],
    ])
    expect(state.mutants.get('m')).toMatchObject({
      survived: true,
      verdict: null,
      units: 3,
    })
  })

  it.each<[string, (facts: IsolatedFacts) => IsolatedFacts]>([
    [
      'a test before them ran out of time and the rest of the file was skipped',
      facts => ({
        ...facts,
        tests: [
          {
            ...facts.tests[0]!,
            message: 'Test timed out in 1000ms.',
            timedOut: true,
            failed: true,
          },
        ],
        reached: false,
      }),
    ],
    ['a suite hook failed', failHook],
    ['the test file failed to load', failLoad],
    [
      'a suite hook ran out of time',
      facts => ({
        ...facts,
        hookError: 'Hook timed out in 1000ms.',
        timedOut: true,
        reached: false,
        tests: [],
      }),
    ],
  ])(
    'runs a unit once more when %s before its tests reached the mutant, and takes the verdict of that run',
    async (_name, stop) => {
      let { session, state, fake } = await createTestRun(
        { onIsolated: spoilFile([1], stop), tests: STOPPED_TESTS },
        { mutants: ['m'], isolate: true },
      )
      let starts: unknown[] = []
      state.report = event => {
        if (event.kind === 'run-start') {
          let { confirming, survivors, retrying, round } = event
          starts.push({ confirming, survivors, retrying, round })
        }
      }

      await runIsolatedRounds(session, state)

      let mutant = state.mutants.get('m')!

      expect(
        fake.calls.isolated.map(plan =>
          plan.units.map(unit => [unit.file.slice(3, 4), unit.limits]),
        ),
      ).toStrictEqual([
        [['a', { hitLimit: 300_000, timeout: 756 }]],
        [
          ['a', { hitLimit: 300_000, timeout: 756 }],
          ['b', { hitLimit: 200_000, timeout: 503 }],
        ],
        [['a', { hitLimit: 300_000, timeout: 756 }]],
      ])
      expect(starts).toStrictEqual([
        { confirming: 0, survivors: 0, retrying: 0, round: 1 },
        { confirming: 0, survivors: 0, retrying: 1, round: 2 },
        { confirming: 0, survivors: 0, retrying: 1, round: 3 },
      ])
      expect(mutant.verdict).toStrictEqual({
        message: 'expected 2 to be 5',
        file: '/t/a.test.ts',
        cause: 'assertion',
        status: 'Killed',
        test: 'a2',
      })
      expect(getFinalStatus(mutant)).toBe('Killed')
      expect(state.diagnostics).toStrictEqual([])
    },
  )

  it('takes the verdict of the rerun, not no coverage, when a test ran out of time before the tests of the only test file of the mutant reached it', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: spoilFile([1], facts => ({
          ...facts,
          tests: [{ ...facts.tests[0]!, timedOut: true }],
          reached: false,
        })),
        tests: STOPPED_TESTS.slice(0, 2),
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(fake.calls.isolated).toHaveLength(3)
    expect(getFinalStatus(state.mutants.get('m')!)).toBe('Killed')
  })

  it.each<[string, (facts: IsolatedFacts) => IsolatedFacts, string]>([
    [
      'a suite hook failed',
      failHook,
      '1 test in t/a.test.ts that reaches this mutant did not run: listen EADDRINUSE: address already in use :::4000',
    ],
    [
      'the test file failed to load',
      failLoad,
      't/a.test.ts failed to load before it reached this mutant: connect ECONNREFUSED 127.0.0.1:5432',
    ],
  ])(
    'gives Error and a warning when the tests that reach the mutant did not run in two runs of their test file, as %s',
    async (_name, stop, message) => {
      let { session, state } = await createTestRun(
        { onIsolated: spoilFile([1, 2], stop), tests: STOPPED_TESTS },
        { mutants: ['m'], isolate: true },
      )

      await runIsolatedRounds(session, state)

      let mutant = state.mutants.get('m')!

      expect(mutant.verdict).toStrictEqual({
        status: 'Error',
        cause: null,
        file: null,
        test: null,
        message,
      })
      expect(getFinalStatus(mutant)).toBe('Error')
      expect(state.diagnostics).toStrictEqual([
        {
          message: `The test file t/a.test.ts gave mutant m no verdict in two runs. ${message}`,
          code: 'tests-stopped-early',
          file: 't/a.test.ts',
          severity: 'warning',
          column: null,
          line: null,
        },
      ])
    },
  )

  it('takes the kill of a later file over the Error of a file whose tests that reach the mutant did not run twice, and keeps its warning', async () => {
    let { session, state } = await createTestRun(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m'], id: 'a1' },
          {
            kills: { m: 'expected 2 to be 5' },
            file: '/t/b.test.ts',
            covers: ['m'],
            id: 'b1',
          },
        ],
        onIsolated: spoilFile([1, 2], failHook),
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(state.mutants.get('m')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'b1',
    })
    expect(state.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual([
      'tests-stopped-early',
    ])
  })

  it('kills once the rerun of the kill repeats it, with no rerun for the tests the unit skipped after the one that killed the mutant', async () => {
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          {
            kills: { m: 'expected 2 to be 5' },
            file: '/t/a.test.ts',
            covers: ['m'],
            id: 'a1',
          },
          { file: '/t/a.test.ts', covers: ['m'], id: 'a2' },
        ],
        onIsolated: result => ({
          units: result.units.map(facts => ({
            ...facts,
            tests: facts.tests.filter(test => test.test === 'a1'),
          })),
        }),
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(fake.calls.isolated).toHaveLength(2)
    expect(state.mutants.get('m')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'a1',
    })
  })

  it('runs an inconclusive unit once more after the test runner lost the run before it, and takes the verdict of the next run', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, plan, call) =>
          call === 1 ?
            { units: [] }
          : spoilFile([2], failHook)(result, plan, call),
        tests: STOPPED_TESTS,
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => unit.file.slice(3, 4)),
      ),
    ).toStrictEqual([['a'], ['a', 'b'], ['a'], ['a']])
    expect(state.mutants.get('m')!.verdict).toMatchObject({
      status: 'Killed',
      test: 'a2',
    })
  })

  it('runs an inconclusive confirmation once more with its doubled time, and takes the verdict of that run', async () => {
    /**
     * The first unit ran out of time on a busy machine, and a suite hook of its
     * confirmation failed on a busy port.
     */
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, plan, call) =>
          call === 1 ?
            {
              units: result.units.map(facts => ({
                ...facts,
                tests: facts.tests.map(test => ({ ...test, timedOut: true })),
              })),
            }
          : spoilFile([2], failHook)(result, plan, call),
        tests: [{ file: '/t/a.test.ts', covers: ['m'], id: 'a1' }],
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan => plan.units.map(unit => unit.limits)),
    ).toStrictEqual([
      [{ hitLimit: 200_000, timeout: 503 }],
      [{ hitLimit: 200_000, timeout: 1006 }],
      [{ hitLimit: 200_000, timeout: 1006 }],
    ])
    expect(state.mutants.get('m')).toMatchObject({
      survived: true,
      verdict: null,
      units: 3,
    })
  })

  it('decides a request in its tenth run at the latest, after three lost runs, a crash, an inconclusive unit, the confirmations of a timer and a hit limit, and kills of two tests that did not count', async () => {
    /**
     * Makes a test of the unit fail after it reached the mutant.
     *
     * @param facts - Facts of a unit.
     * @param test - Id of the test.
     * @returns The facts of the unit with the try of the test failed.
     */
    function fail(facts: IsolatedFacts, test: string): IsolatedFacts {
      return {
        ...facts,
        tests: facts.tests.map(entry =>
          entry.test === test ?
            { ...entry, message: 'expected 1 to be 2', failed: true }
          : entry,
        ),
      }
    }
    let runs: ((facts: IsolatedFacts) => IsolatedFacts[])[] = [
      () => [],
      facts => [{ ...facts, incomplete: 'crash' }],
      facts => [failHook(facts)],
      facts => [fail(facts, 'a1')],
      facts => [
        {
          ...facts,
          tests: facts.tests.map(test => ({ ...test, timedOut: true })),
        },
      ],
      () => [],
      facts => [fail(facts, 'a2')],
      facts => [
        {
          ...facts,
          tests: facts.tests.map(test => ({ ...test, hits: 1_000_000 })),
          hits: 1_000_000,
        },
      ],
      () => [],
      facts => [facts],
    ]
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          { file: '/t/a.test.ts', covers: ['m'], id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m'], id: 'a2' },
        ],
        onIsolated: (result, _plan, call) => ({
          units: result.units.flatMap(runs[call - 1]!),
        }),
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(fake.calls.isolated).toHaveLength(10)
    expect(getFinalStatus(state.mutants.get('m')!)).toBe('Survived')
    expect(state.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual([
      'unconfirmed-kill',
    ])
  })

  it('takes no new test file while its kill waits for a rerun, and moves on once the rerun passes', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: spoilFile([1], facts => ({
          ...facts,
          tests: facts.tests.map(test => ({
            ...test,
            message: 'expected 1 to be 2',
            failed: true,
          })),
        })),
        tests: [
          { file: '/t/a.test.ts', covers: ['m'], id: 'a1' },
          { file: '/t/b.test.ts', covers: ['m'], id: 'b1' },
        ],
      },
      { mutants: ['m'], isolate: true },
    )

    await runIsolatedRounds(session, state)

    expect(
      fake.calls.isolated.map(plan =>
        plan.units.map(unit => unit.file.slice(3, 4)),
      ),
    ).toStrictEqual([['a'], ['a'], ['b']])
    expect(getFinalStatus(state.mutants.get('m')!)).toBe('Survived')
    expect(state.diagnostics.map(diagnostic => diagnostic.code)).toStrictEqual([
      'unconfirmed-kill',
    ])
  })
})
