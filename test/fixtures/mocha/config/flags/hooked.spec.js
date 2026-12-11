let assert = require('node:assert')

describe('hooked', () => {
  it('runs after hook.js', () => {
    assert.strictEqual(globalThis.hooked, true)
  })
})
