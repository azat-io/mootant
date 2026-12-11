'use strict'

let assert = require('node:assert')

let { consume } = require('../src/flag.js')

describe('consume', function () {
  // Fails only where enabled() gives true and data/flag.txt is gone.
  it('gives the flag or nothing', function () {
    let text = consume()
    assert.ok(text === null || text.trim() === 'on')
  })
})
