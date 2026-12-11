import { describe, expect, it } from 'vitest'

import { describeEarlyEnd } from '../../../adapters/shared/describe-early-end'

describe('describeEarlyEnd', () => {
  it.each<
    [
      string,
      { signal: string | null; code: number | null; hung: boolean },
      string,
    ]
  >([
    [
      'its exit code',
      { signal: null, hung: false, code: 1 },
      'exited with code 1',
    ],
    [
      'the signal that stopped it',
      { signal: 'SIGTERM', hung: false, code: null },
      'was stopped by SIGTERM',
    ],
    [
      'the time limit past which the watchdog stopped it',
      { signal: 'SIGKILL', code: null, hung: true },
      'ran past its time limit of 1.5 s and was stopped',
    ],
  ])(
    'names the test file of a test process that ended before mootant set up its module hooks, and %s',
    (_, outcome, ending) => {
      expect(
        describeEarlyEnd(outcome, { display: 'test/a.test.js', limit: 1500 }),
      ).toBe(
        `The test process of test/a.test.js ${ending} before mootant set up its module hooks.`,
      )
    },
  )
})
