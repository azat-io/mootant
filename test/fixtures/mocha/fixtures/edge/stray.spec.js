'use strict'

let assert = require('node:assert')

let { countLoads } = require('../support/count-loads.js')
let { label } = require('../src/label.js')

// Rows run this file alone, with --no-config. Under LOAD_LOG every unit after
// the dry run throws once Mocha started its run, before its first test: an
// error outside tests, which Mocha reports and goes on after.
if (countLoads('stray') > 1) {
  setImmediate(() => {
    setImmediate(() => {
      throw new Error('The clock jumped.')
    })
  })
}

describe('stray', function () {
  // Reaches label and checks little, so its mutants survive it.
  it('labels a name', function () {
    assert.strictEqual(typeof label('stray'), 'string')
  })
})
