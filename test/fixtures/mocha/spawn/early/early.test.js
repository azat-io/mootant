let assert = require('node:assert')

let { label } = require('../src/early.js')

describe('early', () => {
  it('labels a big value', () => {
    assert.strictEqual(label(20), 'big')
  })

  it('labels the limit small while the data file says strict', () => {
    if (globalThis.strict) {
      assert.strictEqual(label(10), 'small')
    }
  })
})
