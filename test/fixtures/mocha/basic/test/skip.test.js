'use strict'

let assert = require('node:assert')

let { release } = require('../src/skip.js')

describe('locks', function () {
  let locks = new Set()

  // Runs after each test, the skipped one too, so a mutant that makes release
  // throw fails this hook for the test that skipped itself, before the next
  // test runs.
  afterEach(function () {
    release(locks)
  })

  it('skips itself', function () {
    this.skip()
  })

  it('takes none', function () {
    assert.strictEqual(locks.size, 0)
  })
})
