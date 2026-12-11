import { describe, expect, it } from 'vitest'

import type { MochaTimedRecord } from '../../../adapters/mocha/types/mocha-timed-record'

import { getDryDeadline } from '../../../adapters/mocha/get-dry-deadline'
import { createMochaStart } from '../../helpers/create-mocha-start'
import { createMochaTry } from '../../helpers/create-mocha-try'
import { createMochaEnd } from '../../helpers/create-mocha-end'

/**
 * Budgets of the dry run.
 */
const TIMEOUTS = { file: 1000, test: 100 }

/**
 * Makes the record of a test Mocha began.
 *
 * @param name - Full name of the test.
 * @param timeout - Mocha's timeout of the test.
 * @returns The record.
 */
function open(name: string, timeout = 2000): MochaTimedRecord {
  return { occurrence: 0, kind: 'open', file: null, time: 0, timeout, name }
}

/**
 * Computes the deadline of a process started at 10 whose last record arrived at
 * 500.
 *
 * @param records - Records so far.
 * @returns The deadline.
 */
function compute(records: MochaTimedRecord[]): number {
  return getDryDeadline({ spawned: 10, last: 500, records }, TIMEOUTS)
}

describe('getDryDeadline', () => {
  it('gives the file budget from the start of a process that wrote no record yet', () => {
    expect(
      getDryDeadline({ spawned: 10, records: [], last: 10 }, TIMEOUTS),
    ).toBe(1010)
  })

  it('moves the file budget on with the arrival of each record outside tries', () => {
    expect(
      compute([
        createMochaStart({ time: 20 }),
        { file: '/p/src/a.js', kind: 'load' },
        { file: '/p/a.test.js', kind: 'spec', time: 30 },
      ]),
    ).toBe(1500)
  })

  it('adds the Mocha timeout of a test as it began, and gives the test budget while its try is open', () => {
    expect(
      compute([createMochaStart(), { kind: 'run', time: 0 }, open('a')]),
    ).toBe(2600)
  })

  it('keeps the Mocha timeout of the open test through the hooks Mocha begins after it and the modules they load, and adds that of the hook', () => {
    expect(
      compute([
        createMochaStart(),
        open('a', 90_000),
        { timeout: 2000, kind: 'beat', time: 0 },
      ]),
    ).toBe(92_600)
    expect(
      compute([
        createMochaStart(),
        open('a', 90_000),
        { timeout: 2000, kind: 'beat', time: 0 },
        { file: '/p/src/a.js', kind: 'load' },
        { file: '/p/src/a.js', kind: 'served' },
      ]),
    ).toBe(92_600)
  })

  it('adds the Mocha timeout of a suite hook through the modules it loads, until another record comes', () => {
    expect(
      compute([
        createMochaStart(),
        { kind: 'run', time: 0 },
        { timeout: 120_000, kind: 'beat', time: 0 },
        { file: '/p/src/a.js', kind: 'mismatched' },
        { file: '/p/src/a.js', kind: 'load' },
      ]),
    ).toBe(121_500)
    expect(
      compute([
        createMochaStart(),
        open('a'),
        { timeout: 3000, kind: 'beat', time: 0 },
        createMochaTry({ name: 'a' }),
      ]),
    ).toBe(1500)
  })

  it('adds nothing for a Mocha timeout of 0, which turns it off', () => {
    expect(compute([createMochaStart(), open('a', 0)])).toBe(600)
    expect(
      compute([createMochaStart(), { kind: 'beat', timeout: 0, time: 0 }]),
    ).toBe(1500)
  })

  it('gives the file budget again once the try ended, though Mocha writes the try of an earlier test again', () => {
    expect(
      compute([createMochaStart(), open('a'), createMochaTry({ name: 'a' })]),
    ).toBe(1500)
    expect(
      compute([
        createMochaStart(),
        open('a'),
        createMochaTry({ name: 'a' }),
        open('b'),
        createMochaTry({ failed: true, name: 'a' }),
      ]),
    ).toBe(2600)
  })

  it("gives a process a second to exit from the end record of Mocha's done, and the file budget after the end record of its exit", () => {
    expect(compute([createMochaStart(), createMochaEnd({ time: 700 })])).toBe(
      1700,
    )
    expect(
      compute([createMochaStart(), createMochaEnd({ via: 'exit', time: 700 })]),
    ).toBe(1500)
  })
})
