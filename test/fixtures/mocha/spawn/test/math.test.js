let assert = require('node:assert')

describe('math', () => {
  it('base adds one', () => {
    assert.strictEqual(1 + 1, 2)
  })

  it('gc doubles', () => {
    assert.strictEqual(2 * 2, 4)
  })
})
