let assert = require('node:assert')

let attempts = 0

describe('retry', () => {
  it('passes on its second attempt', () => {
    attempts += 1
    assert.ok(attempts > 1)
  })
})
