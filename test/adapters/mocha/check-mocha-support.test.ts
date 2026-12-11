import { describe, expect, it } from 'vitest'

import { checkMochaSupport } from '../../../adapters/mocha/check-mocha-support'

describe('checkMochaSupport', () => {
  it('lets options through that mootant keeps, false ones included', () => {
    expect(
      checkMochaSupport({
        'dry-run': false,
        parallel: false,
        dryRun: false,
        watch: false,
        bail: false,
        jobs: 4,
        _: [],
      }),
    ).toStrictEqual([])
  })

  it('refuses --watch', () => {
    expect(() => checkMochaSupport({ watch: true, _: [] })).toThrow(
      new Error(
        'mootant runs each test file once; remove --watch from the Mocha command.',
      ),
    )
  })

  it.each([
    ['dry-run', true],
    ['dryRun', true],
    ['dryRun', 'yes'],
  ])('refuses a dry run under %s: %s', (name, value) => {
    expect(() => checkMochaSupport({ [name]: value, _: [] })).toThrow(
      new Error(
        'mootant needs the tests to run; remove --dry-run from the Mocha command.',
      ),
    )
  })

  it('warns that parallel mode and bail, at any value that is not falsy, are overridden', () => {
    expect(checkMochaSupport({ parallel: true, bail: 1, _: [] })).toStrictEqual(
      [
        {
          message:
            'mootant runs each test file in a process of its own, so --parallel of the Mocha options is overridden.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
        {
          message:
            'mootant runs every test of a file, so --bail of the Mocha options is overridden; an isolated unit still stops at its first failure after the mutant is reached.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
      ],
    )
  })
})
