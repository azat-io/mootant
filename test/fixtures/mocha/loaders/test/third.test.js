'use strict'

let assert = require('node:assert')

let exported = require('../src/third.cjs')

describe('third', function () {
  it('takes a third of a number', function () {
    assert.strictEqual(exported.third(9), 3)
  })

  it('is compiled by the hook of the project that reads a Buffer', function () {
    assert.strictEqual(exported.compiled, true)
  })
})
