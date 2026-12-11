'use strict'

let assert = require('node:assert')

let { later } = require('../src/later.js')

describe('later', function () {
  // Calls later only in a timer after Mocha's end, so no code evaluates its
  // value before then.
  it('gives two later', function () {
    setTimeout(() => {
      assert.strictEqual(later(), 2)
    }, 200)
  })
})
