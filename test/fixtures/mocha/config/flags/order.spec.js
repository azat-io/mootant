let assert = require('node:assert')

describe('order', () => {
  it('fails first', () => {
    assert.strictEqual(1, 2)
  })

  it('passes after', () => {
    assert.strictEqual(1, 1)
  })
})
