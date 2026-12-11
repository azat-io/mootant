import assert from 'node:assert'

import { total } from '../src/total.js'

describe('total', function () {
  it('adds the values', function () {
    assert.strictEqual(total([1, 2, 3]), 6)
  })
})
