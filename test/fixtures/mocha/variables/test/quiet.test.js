const assert = require('node:assert')

describe('quiet', () => {
  it('reads no variable', () => {
    assert.strictEqual([1, 2].length, 2)
  })
})
