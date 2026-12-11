'use strict'

let assert = require('node:assert')

let { listCases } = require('../src/cases.js')

// The tests come from a list as the file loads, so a mutant that empties it
// leaves the file without tests, which only --fail-zero fails.
describe('cases', function () {
  for (let name of listCases(['first', '#draft', 'second'])) {
    it(`handles ${name}`, function () {
      assert.ok(!name.startsWith('#'))
    })
  }
})
