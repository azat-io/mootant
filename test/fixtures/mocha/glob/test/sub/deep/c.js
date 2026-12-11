let assert = require('node:assert')

let { value } = require('../../../src/value.js')

describe('c', () => {
  it('gives one', () => {
    assert.strictEqual(value(), 1)
  })
})
