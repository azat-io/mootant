'use strict'

let assert = require('node:assert')

let { double } = require('../src/double.ts')

describe('double', function () {
  it('doubles a number', function () {
    assert.strictEqual(double(3), 6)
  })
})
