'use strict'

let assert = require('node:assert')

let { isSet } = require('../src/flag.js')
let { mark } = require('../src/mark.js')

// A hook outside any describe: Mocha adds it to the root suite, so it runs
// before every test of every file in the same process.
beforeEach(function () {
  mark()
})

describe('R', function () {
  it('r1 runs after the root hook of its own file', function () {
    assert.strictEqual(isSet(globalThis.rootHookRan), true)
  })
})
