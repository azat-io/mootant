let assert = require('node:assert')

describe('gc', () => {
  it('has the gc of --expose-gc', () => {
    assert.strictEqual(typeof globalThis.gc, 'function')
  })
})
