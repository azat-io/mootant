'use strict'

let assert = require('node:assert')

let { listChecks } = require('../src/forbid.js')

// A check that is not ready becomes a test without a body, which Mocha skips,
// and which fails under --forbid-pending.
describe('release checks', function () {
  for (let check of listChecks()) {
    if (check.ready) {
      it(check.name, function () {
        assert.ok(check.name.length > 0)
      })
    } else {
      it(check.name)
    }
  }
})
