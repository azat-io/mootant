import { describe, expect, it } from 'vitest'

import type { MochaRecord } from '../../../adapters/mocha/types/mocha-record'

import { findOpenTry } from '../../../adapters/mocha/find-open-try'
import { createMochaTry } from '../../helpers/create-mocha-try'

/**
 * Makes the record of a test Mocha began.
 *
 * @param name - Full name of the test.
 * @param occurrence - Earlier tests of the process with the same name.
 * @returns The record.
 */
function open(name: string, occurrence = 0): MochaRecord {
  return { timeout: 2000, kind: 'open', file: null, occurrence, name }
}

describe('findOpenTry', () => {
  it('finds the last test that began with no try after it', () => {
    expect(
      findOpenTry([
        open('a'),
        createMochaTry({ name: 'a' }),
        { kind: 'beat', timeout: 0 },
        open('b'),
      ]),
    ).toStrictEqual(open('b'))
  })

  it('finds none before a test began or once its try ended, by name and occurrence', () => {
    expect(
      findOpenTry([createMochaTry({ skipped: true, name: 'a' })]),
    ).toBeUndefined()
    expect(
      findOpenTry([open('a', 1), createMochaTry({ name: 'a' })]),
    ).toStrictEqual(open('a', 1))
    expect(
      findOpenTry([open('a'), createMochaTry({ name: 'b' })]),
    ).toStrictEqual(open('a'))
    expect(
      findOpenTry([open('a', 1), createMochaTry({ occurrence: 1, name: 'a' })]),
    ).toBeUndefined()
  })

  it('keeps a test open when Mocha writes the try of an earlier test again for a late failure', () => {
    expect(
      findOpenTry([
        open('a'),
        createMochaTry({ name: 'a' }),
        open('b'),
        createMochaTry({ message: 'late', failed: true, name: 'a' }),
      ]),
    ).toStrictEqual(open('b'))
  })
})
