'use strict'

let assert = require('node:assert')

let scale = require('../src/commonjs/scale.js')

describe('scale', function () {
  it('multiplies by the factor', function () {
    assert.strictEqual(scale.scale(6, 3), 18)
  })

  it('is compiled by Babel', function () {
    assert.strictEqual(scale.compiled, true)
  })
})
