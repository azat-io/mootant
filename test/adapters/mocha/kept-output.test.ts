import { describe, expect, it } from 'vitest'

import { KEPT_OUTPUT } from '../../../adapters/mocha/kept-output'

describe('KEPT_OUTPUT', () => {
  it('keeps the last 100,000 characters of what a test process of Mocha prints', () => {
    expect(KEPT_OUTPUT).toBe(100_000)
  })
})
