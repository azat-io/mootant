'use strict'

let assert = require('node:assert')

let { backoff } = require('../src/backoff.js')

describe('backoff', function () {
  // A mutant that makes the first attempt wait as long as a later one slows
  // this test past a timeout of 50 ms, which --inspect turns off.
  it('retries the first attempt at once', function (done) {
    setTimeout(done, backoff(1))
  })

  it('waits longer before a later attempt', function () {
    assert.strictEqual(backoff(2), 120)
  })
})
