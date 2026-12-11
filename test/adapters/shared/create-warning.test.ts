import { describe, expect, it } from 'vitest'

import { createWarning } from '../../../adapters/shared/create-warning'

describe('createWarning', () => {
  it('creates a warning about the test command, tied to no place in a file', () => {
    expect(
      createWarning('mootant ignores $ARGS of the test command.'),
    ).toStrictEqual({
      message: 'mootant ignores $ARGS of the test command.',
      code: 'config-overridden',
      severity: 'warning',
      column: null,
      line: null,
      file: null,
    })
  })
})
