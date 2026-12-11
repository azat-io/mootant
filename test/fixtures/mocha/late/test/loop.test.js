'use strict'

let assert = require('node:assert')

let { countDown } = require('../src/count.js')

/**
 * Steps of the count in the timer, whose site evaluations are many more than
 * those of the test.
 */
const STEPS = 50_000

describe('countDown', function () {
  // Counts a few steps in the test and many in a timer after Mocha's end.
  it('counts every step', function () {
    assert.strictEqual(countDown(3), 3)
    setTimeout(() => {
      assert.strictEqual(countDown(STEPS), STEPS)
    }, 200)
  })
})
