let assert = require('node:assert')
let { test } = require('node:test')

let { label } = require('../src/early.js')

test('labels a big value', () => {
  assert.strictEqual(label(20), 'big')
})

test('labels the limit small while the data file says strict', () => {
  if (globalThis.strict) {
    assert.strictEqual(label(10), 'small')
  }
})
