'use strict'

let assert = require('node:assert')

let { isEmpty, first, last } = require('../src/retry.js')

describe('retry', function () {
  this.retries(2)

  // Passes on its first attempt, and fails all three under a mutant it catches.
  it('takes the first item', function () {
    assert.strictEqual(first(['a', 'b']), 'a')
  })

  // Its first two attempts fail before they reach the source, as a service that
  // is not up yet would fail them, so only its last attempt meets a mutant.
  let starts = 0
  it('takes the last item once the service is up', function () {
    starts += 1
    if (starts < 3) {
      throw new Error('The service is not up yet')
    }
    assert.strictEqual(last(['a', 'b']), 'b')
  })

  // Its first attempt fails after it reached the source and its second passes,
  // so a mutant that the check misses survives the failed attempt.
  let tries = 0
  it('tells an empty list on its second try', function () {
    tries += 1
    let empty = isEmpty([])
    if (tries === 1) {
      throw new Error('The first try is flaky')
    }
    assert.strictEqual(empty, true)
  })
})
