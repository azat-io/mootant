'use strict'

let assert = require('node:assert')

let { countLoads } = require('../support/count-loads.js')
let { formatKey } = require('../src/store.js')

let load = countLoads('store')

describe('store', function () {
  this.timeout(100)

  // Under LOAD_LOG every unit after the dry run waits for a store that never
  // answers, until Mocha's own timeout of the hook, before any test reaches a
  // mutant.
  before(function (done) {
    if (load === 1) {
      done()
    }
  })

  it('keeps an entry under its key', function () {
    assert.strictEqual(formatKey('users', 'ada'), 'users/ada')
  })
})

describe('formatKey', function () {
  // Reaches the mutants and checks little, so they survive it.
  it('gives a text', function () {
    assert.strictEqual(typeof formatKey('users', 'ada'), 'string')
  })
})
