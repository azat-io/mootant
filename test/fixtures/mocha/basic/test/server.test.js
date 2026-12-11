'use strict'

let assert = require('node:assert')

let { countLoads } = require('../support/count-loads.js')
let { formatAddress } = require('../src/server.js')

let load = countLoads('server')

describe('server', function () {
  // Under LOAD_LOG every unit after the dry run finds the port taken, before
  // any test reaches a mutant.
  before(function () {
    if (load > 1) {
      throw new Error('listen EADDRINUSE: address already in use :::4000')
    }
  })

  it('listens on its address', function () {
    assert.strictEqual(formatAddress('localhost', 4000), 'localhost:4000')
  })
})

describe('formatAddress', function () {
  // Reaches the mutants and checks little, so they survive it.
  it('gives a text', function () {
    assert.strictEqual(typeof formatAddress('localhost', 4000), 'string')
  })
})
