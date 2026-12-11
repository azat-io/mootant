'use strict'

let assert = require('node:assert')

let limits = require('../src/limits.js')

describe('limits', function () {
  it('waits a tenth of a second between attempts', function () {
    assert.strictEqual(limits.delay, 100)
  })
})
