'use strict'

let assert = require('node:assert')

let { greet } = require('../src/greet.js')

describe('greet', function () {
  before(function (done) {
    setTimeout(done, 50)
  })

  it('greets by name', function () {
    console.log('greeting on stdout')
    console.error('greeting on stderr')
    assert.strictEqual(greet('Ada'), 'hello, Ada')
  })

  it('greets later', function (done) {
    setTimeout(() => {
      assert.strictEqual(greet('Bo'), 'hello, Bo')
      done()
    }, 30)
  })

  it.skip('greets nobody yet', function () {})
})
