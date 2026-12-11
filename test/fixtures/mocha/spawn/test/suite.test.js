let assert = require('node:assert')

describe('suite', () => {
  it('sees the variable the rc file set', () => {
    assert.strictEqual(globalThis.suite, 'spawned')
  })
})
