'use strict'

let assert = require('node:assert')

let { total } = require('../src/tally.js')

describe('total', function () {
  it('adds the values', function () {
    assert.strictEqual(total([1, 2]), 3)
  })

  // Reaches the mutants of total and checks nothing, so with a mutant only the
  // unit's own bail keeps it from running after the test above failed.
  it('takes one value', function () {
    total([5])
  })
})
