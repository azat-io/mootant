'use strict'

let assert = require('node:assert')

let { first, last } = require('../src/pair.js')

describe('O', function () {
  it.only('o1 (only)', function () {
    assert.strictEqual(first([1, 2]), 1)
  })

  it('o2', function () {
    assert.strictEqual(last([1, 2]), 2)
  })
})
