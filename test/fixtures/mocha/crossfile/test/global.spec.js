'use strict'

let assert = require('node:assert')

let { isSet } = require('../src/flag.js')

describe('G', function () {
  it('g1 needs the global of installs.spec.js', function () {
    assert.strictEqual(isSet(globalThis.installed), true)
  })
})
