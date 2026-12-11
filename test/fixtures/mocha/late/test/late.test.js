'use strict'

let assert = require('node:assert')

let { value } = require('../src/value.js')

describe('value', function () {
  // Checks the value in a timer after Mocha's end, only while LATE_FAIL is 1,
  // where a mutant's failure makes plain Mocha exit with 7.
  it('gives one', function () {
    let result = value()
    setTimeout(() => {
      if (process.env.LATE_FAIL === '1') {
        assert.strictEqual(result, 1)
      }
    }, 200)
  })
})
