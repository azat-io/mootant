'use strict'

let { createServer } = require('node:net')
let assert = require('node:assert')

let { stop } = require('../src/serve.js')

describe('stop', function () {
  let server

  before(function (done) {
    server = createServer()
    server.listen(0, '127.0.0.1', done)
  })

  // A server left open keeps a plain run alive after Mocha's end, as an open
  // handle does without --exit, for longer than mootant waits.
  after(function () {
    stop(server)
  })

  it('listens on a port of its own', function () {
    assert.ok(server.address().port > 0)
  })
})
