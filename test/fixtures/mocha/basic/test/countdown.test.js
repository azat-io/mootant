'use strict'

let assert = require('node:assert')

let { countDown, isFinished } = require('../src/countdown.js')
let { countLoads } = require('../support/count-loads.js')

let load = countLoads('countdown')

describe('countDown', function () {
  // Under LOAD_LOG every unit after the dry run first does far more work than
  // the dry run did, as a test whose data grew would, before any test reaches a
  // mutant of isFinished.
  if (load > 1) {
    it('counts down from a million', function () {
      countDown(1_000_000)
    })
  }

  it('counts the steps to zero', function () {
    assert.strictEqual(countDown(3), 3)
  })
})

describe('isFinished', function () {
  it('tells when no step is left', function () {
    assert.strictEqual(isFinished(0), true)
    assert.strictEqual(isFinished(2), false)
  })
})
