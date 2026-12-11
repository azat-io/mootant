let assert = require('node:assert')

describe('a', () => {
  it('runs after the setup', () => {
    assert.strictEqual(globalThis.ready, true)
  })
})
