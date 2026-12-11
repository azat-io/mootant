import { describe, expect, it } from 'vitest'

import { NODE_FILE_FLAGS } from '../../../adapters/shared/node-file-flags'

describe('NODE_FILE_FLAGS', () => {
  it('names the flags whose value is a file Node reads as it starts', () => {
    expect(NODE_FILE_FLAGS).toStrictEqual(
      new Set([
        '--experimental-config-file',
        '--env-file-if-exists',
        '--config-file',
        '--env-file',
      ]),
    )
  })
})
