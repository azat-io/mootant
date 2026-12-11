'use strict'

let assert = require('node:assert')

let { isAdult } = require('../src/age.js')

describe('age', function () {
  it('tells an adult of 30', function () {
    assert.strictEqual(isAdult(30), true)
    assert.strictEqual(isAdult(5), false)
  })

  it('tells an adult of 18', function () {
    assert.strictEqual(isAdult(18), true)
    assert.strictEqual(isAdult(5), false)
  })
})
