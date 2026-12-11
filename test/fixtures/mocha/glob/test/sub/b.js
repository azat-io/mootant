let assert = require('node:assert')

let { value } = require('../../src/value.js')

describe('b', () => {
  it('gives a number', () => {
    assert.strictEqual(typeof value(), 'number')
  })
})
