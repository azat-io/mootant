'use strict'

let assert = require('node:assert')

let { isPositive, add } = require('../src/math.js')

describe('math', function () {
  it('adds', function () {
    assert.strictEqual(add(2, 3), 5)
  })

  // Checks no value at the boundary, so a mutant that moves it survives.
  it('tells a positive number', function () {
    assert.strictEqual(isPositive(1), true)
    assert.strictEqual(isPositive(-1), false)
  })
})
