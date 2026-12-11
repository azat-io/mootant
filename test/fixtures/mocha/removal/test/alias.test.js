'use strict'

let assert = require('node:assert')

let { consume } = require('../src/alias.js')

describe('consume through a link', function () {
  // Fails only where enabled() gives true and the target of aliases/flag.txt
  // is gone.
  it('gives the flag or nothing', function () {
    let text = consume()
    assert.ok(text === null || text.trim() === 'on')
  })
})
