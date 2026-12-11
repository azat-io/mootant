'use strict'

let attempts = 0

describe('retried with a timeout', function () {
  this.timeout(200)
  this.retries(5)

  // Every attempt but the last never settles, so Mocha's timeout fails it and
  // Mocha retries the test: together the attempts take longer than the timeout
  // of one of them and the dry run's budget of a test.
  it('passes after the attempts that Mocha timed out', function () {
    attempts += 1
    return attempts > 5 ? Promise.resolve() : new Promise(() => {})
  })
})
