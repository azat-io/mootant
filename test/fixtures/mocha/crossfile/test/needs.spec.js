'use strict'

let assert = require('node:assert')

let { isSet } = require('../src/flag.js')

describe('N', function () {
  it('n1 needs the root hook of roothook.spec.js', function () {
    assert.strictEqual(isSet(globalThis.rootHookRan), true)
  })
})
