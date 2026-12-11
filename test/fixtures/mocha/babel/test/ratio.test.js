'use strict'

let assert = require('node:assert')

let ratio = require('../src/ratio.cjs')

describe('ratio', function () {
  it('divides the part by the whole', function () {
    assert.strictEqual(ratio.ratio(6, 3), 2)
  })

  it('is compiled by Babel', function () {
    assert.strictEqual(ratio.compiled, true)
  })
})
