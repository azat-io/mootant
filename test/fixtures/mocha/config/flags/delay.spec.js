let assert = require('node:assert')

// Under --delay Mocha waits for run(), which this file never calls.
describe('delay', () => {
  it('never starts', () => {
    assert.ok(true)
  })
})
