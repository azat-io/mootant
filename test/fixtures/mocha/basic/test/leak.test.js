'use strict'

let assert = require('node:assert')

let { remember } = require('../src/leak.js')

describe('remember', function () {
  // A mutant that writes the global object fails this test under --check-leaks
  // only.
  it('keeps a name', function () {
    let registry = new Set()
    remember(registry, 'a')
    assert.deepStrictEqual([...registry], ['a'])
  })
})
