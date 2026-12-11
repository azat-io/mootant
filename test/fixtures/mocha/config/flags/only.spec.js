let assert = require('node:assert')

describe('only', () => {
  it.only('runs alone', () => {
    assert.ok(true)
  })

  it('is left out', () => {
    assert.ok(true)
  })
})
