import { describe, expect, it } from 'vitest'

import { ASSIGNMENT } from '../../../adapters/shared/assignment'

describe('ASSIGNMENT', () => {
  it.each(['A=1', 'node_env=', '_X1=a=b'])(
    'matches %s, a word that sets a variable',
    word => {
      expect(ASSIGNMENT.test(word)).toBe(true)
    },
  )

  it.each(['1A=1', '--a=b', 'A', 'cross-env'])(
    'does not match %s, which sets no variable',
    word => {
      expect(ASSIGNMENT.test(word)).toBe(false)
    },
  )
})
