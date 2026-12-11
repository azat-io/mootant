'use strict'

let assert = require('node:assert')

let { openLedger } = require('../src/hooks.js')

// The rows that require support/root-hooks.js check the ledger of the root hook
// plugin around this test as well.
describe('openLedger', function () {
  it('opens a ledger', function () {
    assert.strictEqual(openLedger().open, true)
  })
})
