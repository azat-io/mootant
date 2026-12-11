'use strict'

let { checkLedger, openLedger } = require('../src/hooks.js')

let ledger = null

// A root hook plugin of the rows that require it: its hooks run around the
// tests of every file.
module.exports.mochaHooks = {
  beforeAll() {
    ledger = openLedger()
  },
  afterEach() {
    checkLedger(ledger)
  },
}
