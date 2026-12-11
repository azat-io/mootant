import assert from 'node:assert'

import { isShrinking, scale } from '../src/scale.mjs'

describe('scale', function () {
  it('multiplies by the factor', function () {
    assert.strictEqual(scale(2, 3), 6)
  })

  // Checks no factor of one, so a mutant that moves the boundary survives.
  it('tells a factor that shrinks', function () {
    assert.strictEqual(isShrinking(0.5), true)
    assert.strictEqual(isShrinking(2), false)
  })
})
