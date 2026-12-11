import { describe, expect, it } from 'vitest'

import type { RunEvent } from '../../../types/run/run-event'

import { previewIsolatedUnit } from '../../../core/run/preview-isolated-unit'
import { runIsolatedRounds } from '../../../core/run/run-isolated-rounds'
import { createTestRun } from '../../helpers/create-test-run'

describe('previewIsolatedUnit', () => {
  it('counts the verdicts of isolated units as they end, a kill once its rerun repeats it', async () => {
    let { session, state, fake } = await createTestRun(
      {
        tests: [
          { covers: ['kept', 'killed'], file: '/t/a.test.ts', id: 'a1' },
          {
            kills: { late: 'late boom', killed: 'boom' },
            covers: ['kept', 'killed', 'late'],
            file: '/t/b.test.ts',
            id: 'b1',
          },
          { file: '/t/c.test.ts', covers: ['late'], id: 'c1' },
        ],
      },
      { mutants: ['kept', 'killed', 'late'], isolate: true },
    )
    let events: (RunEvent | string)[] = []
    state.report = event => {
      events.push(event.kind === 'run-start' ? `run ${event.round}` : event)
    }
    fake.context!.onUnitEnd = end => {
      events.push(`end ${end!.unit}`)
      previewIsolatedUnit(state, end!)
    }

    await runIsolatedRounds(session, state)

    expect(events).toStrictEqual([
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 0, error: 0 },
      'run 1',
      'end 0',
      'end 1',
      'end 2',
      'run 2',
      'end 0',
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 1, error: 0 },
      'end 1',
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 1, error: 0 },
      'end 2',
      'run 3',
      'end 0',
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 2, error: 0 },
    ])
    expect(state.live!.running).toBeNull()
    expect(state.live!.preview.size).toBe(0)
  })

  it('counts no survivor for an inconclusive unit before its rerun', async () => {
    /**
     * `a1` reaches the mutant in the dry run, and in the first unit it fails on
     * a busy port before it gets there; `a2` reaches it and passes.
     */
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, _plan, call) => ({
          units: result.units.map(facts => ({
            ...facts,
            tests: facts.tests.map(test =>
              call === 1 && test.test === 'a1' ?
                {
                  ...test,
                  message: 'connect ECONNREFUSED 127.0.0.1:5432',
                  reached: false,
                  failed: true,
                }
              : test,
            ),
          })),
        }),
        tests: [
          { file: '/t/a.test.ts', covers: ['m'], id: 'a1' },
          { file: '/t/a.test.ts', covers: ['m'], id: 'a2' },
        ],
      },
      { mutants: ['m'], isolate: true },
    )
    let events: (RunEvent | string)[] = []
    state.report = event => {
      events.push(event.kind === 'run-start' ? `run ${event.round}` : event)
    }
    fake.context!.onUnitEnd = end => {
      events.push(`end ${end!.unit}`)
      previewIsolatedUnit(state, end!)
    }

    await runIsolatedRounds(session, state)

    expect(events).toStrictEqual([
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 0, error: 0 },
      'run 1',
      'end 0',
      'run 2',
      'end 0',
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 0, error: 0 },
    ])
  })

  it('counts no kill for a test file that failed to load before anything reached the mutant, until its rerun', async () => {
    let { session, state, fake } = await createTestRun(
      {
        onIsolated: (result, _plan, call) => ({
          units: result.units.map(facts =>
            call === 1 ?
              {
                ...facts,
                loadError: 'connect ECONNREFUSED 127.0.0.1:5432',
                reached: false,
                tests: [],
              }
            : facts,
          ),
        }),
        tests: [{ file: '/t/a.test.ts', covers: ['m'], id: 'a1' }],
      },
      { mutants: ['m'], isolate: true },
    )
    let events: (RunEvent | string)[] = []
    state.report = event => {
      events.push(event.kind === 'run-start' ? `run ${event.round}` : event)
    }
    fake.context!.onUnitEnd = end => {
      events.push(`end ${end!.unit}`)
      previewIsolatedUnit(state, end!)
    }

    await runIsolatedRounds(session, state)

    expect(events).toStrictEqual([
      { kind: 'verdicts', survived: 0, timeout: 0, killed: 0, error: 0 },
      'run 1',
      'end 0',
      'run 2',
      'end 0',
      { kind: 'verdicts', survived: 1, timeout: 0, killed: 0, error: 0 },
    ])
  })

  it('counts nothing without facts or a running isolated run', async () => {
    let { state } = await createTestRun(
      { tests: [{ file: '/t/a.test.ts', covers: ['m'], id: 'a1' }] },
      { mutants: ['m'], isolate: true },
    )
    let events: RunEvent[] = []
    state.report = event => {
      events.push(event)
    }
    let facts = {
      incomplete: null,
      hookError: null,
      loadError: null,
      timedOut: false,
      reached: true,
      duration: 1,
      strays: [],
      tests: [],
      hits: 1,
      unit: 0,
    }

    previewIsolatedUnit(state, { unit: 0, facts })
    state.live!.running = {
      requests: [
        {
          file: '/t/a.test.ts',
          confirming: false,
          crashed: false,
          retried: false,
          raised: false,
          mutant: 'm',
        },
      ],
      plan: { units: [] },
    }
    previewIsolatedUnit(state, { unit: 0 })

    expect(events).toStrictEqual([])
  })
})
