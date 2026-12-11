'use strict'

let assert = require('node:assert')

let attempts = 0

describe('retried without a timeout', function () {
  this.timeout(0)
  this.retries(5)

  // Each attempt takes 150 ms and all but the last fail, so Mocha retries the
  // test: together the attempts take longer than the dry run's budget of a
  // test, which Mocha's timeout, turned off, adds nothing to.
  it('passes on its sixth attempt', async function () {
    attempts += 1
    await new Promise(resolve => {
      setTimeout(resolve, 150)
    })
    assert.ok(attempts > 5)
  })
})
