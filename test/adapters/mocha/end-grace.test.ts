import { describe, expect, it } from 'vitest'

import { END_GRACE } from '../../../adapters/mocha/end-grace'

describe('END_GRACE', () => {
  it("gives a test process one second to exit after Mocha's done", () => {
    expect(END_GRACE).toBe(1000)
  })
})
