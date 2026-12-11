'use strict'

let assert = require('node:assert')

let { reply } = require('../src/reply.js')

describe('reply', function () {
  // Mocha's own timeout comes long before mootant's watchdog.
  this.timeout(100)

  it('answers with the message', function (done) {
    reply('!', answer => {
      assert.strictEqual(answer, '!')
      done()
    })
  })
})
