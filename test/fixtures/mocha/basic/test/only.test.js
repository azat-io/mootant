'use strict'

let assert = require('node:assert')

let { trim, pad } = require('../src/only.js')

// In a run of several files the .only test would leave the other files without
// tests, so the rows that compare with plain Mocha run this file alone.
describe('text', function () {
  it.only('trims', function () {
    assert.strictEqual(trim(' a '), 'a')
  })

  it('pads', function () {
    assert.strictEqual(pad('a'), ' a ')
  })
})
