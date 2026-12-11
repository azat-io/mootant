import assert from 'node:assert'

import { quarter } from '../src/quarter.mts'

describe('quarter', function () {
  it('takes a quarter of a number', function () {
    assert.strictEqual(quarter(8), 2)
  })
})
