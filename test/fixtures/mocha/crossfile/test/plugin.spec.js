'use strict'

let assert = require('node:assert')

let { isSet } = require('../src/flag.js')

describe('P', function () {
  it('p1 needs the root hook plugin', function () {
    assert.strictEqual(isSet(globalThis.pluginRan), true)
  })
})
