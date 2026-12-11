import { describe, expect, it } from 'vitest'

import { removeDebugFlags } from '../../../adapters/shared/remove-debug-flags'

describe('removeDebugFlags', () => {
  it('leaves the inspector and debug flags out with their values and a warning each, and keeps the others', () => {
    expect(
      removeDebugFlags([
        ['--inspect-brk'],
        ['--expose-gc'],
        ['--inspect-port', '9229'],
        ['--require', './setup.js'],
        ['--debug-port=1'],
      ]),
    ).toStrictEqual({
      diagnostics: ['--inspect-brk', '--inspect-port', '--debug-port=1'].map(
        flag => ({
          message: `mootant ignores ${flag} of the test command.`,
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        }),
      ),
      flags: ['--expose-gc', '--require', './setup.js'],
    })
  })

  it('names where the flags come from in the warnings', () => {
    expect(
      removeDebugFlags([['--inspect'], ['--expose-gc']], 'the Mocha options'),
    ).toStrictEqual({
      diagnostics: [
        {
          message: 'mootant ignores --inspect of the Mocha options.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
      ],
      flags: ['--expose-gc'],
    })
  })

  it('keeps no flags when there are none', () => {
    expect(removeDebugFlags([])).toStrictEqual({ diagnostics: [], flags: [] })
  })
})
