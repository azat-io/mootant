import { describe, expect, it } from 'vitest'

import { getTestId } from '../../../adapters/shared/get-test-id'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { foldTries } from '../../../adapters/mocha/fold-tries'

/**
 * Gives the id of a test of the file `/p/a.test.js`.
 *
 * @param name - Full name.
 * @param occurrence - Earlier tests of the file with that name.
 * @returns Its id.
 */
function id(name: string, occurrence = 0): string {
  return getTestId('/p', '/p/a.test.js', { occurrence, name })
}

describe('foldTries', () => {
  it("keeps one try per test in the order the tests began, the later record in the earlier one's place, under ids of the unit's file", () => {
    let tries = foldTries(
      [
        createMochaTry({ file: '/p/setup.js', covers: ['s1'], name: 'a' }),
        createMochaTry({ occurrence: 1, skipped: true, name: 'a' }),
        { kind: 'reached', time: 0, hits: 1 },
        createMochaTry({ timedOut: true, reached: true, name: 'b' }),
        createMochaTry({
          file: '/p/setup.js',
          message: 'late',
          covers: ['s1'],
          reached: true,
          failed: true,
          duration: 9,
          name: 'a',
          hits: 4,
        }),
      ],
      { file: '/p/a.test.js', mutant: 'm1', root: '/p' },
    )

    expect(tries).toStrictEqual([
      {
        facts: {
          message: 'late',
          timedOut: false,
          covers: ['s1'],
          skipped: false,
          test: id('a'),
          reached: true,
          mutant: 'm1',
          failed: true,
          duration: 9,
          strays: [],
          hits: 4,
        },
        name: 'a',
      },
      {
        facts: {
          test: id('a', 1),
          timedOut: false,
          reached: false,
          message: null,
          skipped: true,
          failed: false,
          mutant: 'm1',
          duration: 3,
          covers: [],
          strays: [],
          hits: 0,
        },
        name: 'a',
      },
      {
        facts: {
          timedOut: true,
          skipped: false,
          message: null,
          failed: false,
          reached: true,
          test: id('b'),
          mutant: 'm1',
          duration: 3,
          covers: [],
          strays: [],
          hits: 0,
        },
        name: 'b',
      },
    ])
  })

  it('leaves out a test that Mocha skipped without beginning it, unless it failed, and keeps one that skipped itself', () => {
    expect(
      foldTries(
        [
          createMochaTry({ started: false, skipped: true, name: 'a' }),
          createMochaTry({ skipped: true, reached: true, name: 'b' }),
          createMochaTry({ started: false, skipped: true, name: 'c' }),
          createMochaTry({
            message: 'late',
            started: false,
            skipped: true,
            failed: true,
            name: 'c',
          }),
        ],
        { file: '/p/a.test.js', mutant: 'm1', root: '/p' },
      ).map(({ facts }) => [
        facts.test,
        facts.skipped,
        facts.reached,
        facts.failed,
      ]),
    ).toStrictEqual([
      [id('b'), true, true, false],
      [id('c'), true, false, true],
    ])
  })

  it('gives a dry unit tries with no mutant, and none without try records', () => {
    expect(
      foldTries([createMochaTry({ name: 'a' })], {
        file: '/p/a.test.js',
        mutant: null,
        root: '/p',
      }).map(({ facts }) => facts.mutant),
    ).toStrictEqual([null])
    expect(
      foldTries([{ kind: 'run', time: 0 }], {
        file: '/p/a.test.js',
        mutant: 'm1',
        root: '/p',
      }),
    ).toStrictEqual([])
  })
})
