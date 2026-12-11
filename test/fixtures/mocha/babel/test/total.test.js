'use strict'

let assert = require('node:assert')

let total = require('../src/total.js')

describe('total', function () {
  it('adds the values', function () {
    assert.strictEqual(total.total([1, 2, 3]), 6)
  })

  it('is compiled by Babel', function () {
    assert.strictEqual(total.compiled, true)
  })
})
