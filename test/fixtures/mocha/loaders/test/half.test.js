'use strict'

let assert = require('node:assert')

let exported = require('../src/half.js')

describe('half', function () {
  it('halves a number', function () {
    assert.strictEqual(exported.half(4), 2)
  })

  it('is compiled by the hook of the project', function () {
    assert.strictEqual(exported.compiled, true)
  })
})
