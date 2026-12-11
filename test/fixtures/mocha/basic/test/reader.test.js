'use strict'

let assert = require('node:assert')

let { readLater } = require('../src/reader.js')

describe('readLater', function () {
  // A mutant makes the callback of setImmediate throw, which Mocha charges to
  // this test.
  it('reads the text on the next turn', function (done) {
    readLater('ok', value => {
      assert.strictEqual(value, 'OK')
      done()
    })
  })
})
