'use strict'

let { createServer } = require('node:net')
let assert = require('node:assert')

let { countLoads } = require('../support/count-loads.js')
let { label } = require('../src/label.js')

// Rows run this file alone, with --no-config. Under LOAD_LOG every unit after
// the dry run starts a server on STOCK_PORT as the file loads, without waiting
// for it, where the row holds the port, so Mocha makes up a run for the error
// before its own run.
if (countLoads('listen') > 1) {
  createServer().listen(Number(process.env.STOCK_PORT))
}

describe('listen', function () {
  // Reaches label and checks little, so its mutants survive it.
  it('labels a name', function () {
    assert.strictEqual(typeof label('listen'), 'string')
  })
})
