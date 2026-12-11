'use strict'

let assert = require('node:assert')

let { expire } = require('../src/expire.js')

describe('expire', function () {
  // The callback checks the copy two seconds after the test, after Mocha's end
  // and after the second mootant waits for the process to exit, where a
  // mutant's error makes plain Mocha exit with 7.
  it('hands an expired copy of the entry to a callback later', function () {
    let entry = { key: 'a' }
    let returned = expire(entry, 2000, copy => {
      assert.strictEqual(copy.expired, true)
    })
    assert.strictEqual(returned, entry)
  })
})
