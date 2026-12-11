import { describe, expect, it } from 'vitest'

import { filterMochaArguments } from '../../../adapters/mocha/filter-mocha-arguments'

/**
 * Flags every unit runs with, mootant's reporter at `/work/reporter.cjs`.
 */
const FLAGS = ['--no-parallel', '--no-bail', '--reporter', '/work/reporter.cjs']

/**
 * What a unit with Mocha's timeouts on gets.
 */
const INPUT = { reporter: '/work/reporter.cjs', timeouts: true }

describe('filterMochaArguments', () => {
  it('appends the flags of a unit after the arguments, which stay as written', () => {
    let given = ['--parallel', '-b', '--reporter', 'dot', '--inspect', 'test']

    expect(filterMochaArguments(given, INPUT)).toStrictEqual([
      ...given,
      ...FLAGS,
    ])
    expect(filterMochaArguments([], INPUT)).toStrictEqual(FLAGS)
  })

  it('puts the flags before a -- the arguments keep, so that they stay flags', () => {
    expect(
      filterMochaArguments(['--recursive', '--', 'a.js', '--', 'b.js'], INPUT),
    ).toStrictEqual(['--recursive', ...FLAGS, '--', 'a.js', '--', 'b.js'])
  })

  it("turns Mocha's timeouts off last, over a --timeout of the arguments, when they are off", () => {
    expect(
      filterMochaArguments(['-t', '50', '--', 'a.js'], {
        ...INPUT,
        timeouts: false,
      }),
    ).toStrictEqual(['-t', '50', ...FLAGS, '--timeout=0', '--', 'a.js'])
  })
})
