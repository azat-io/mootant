'use strict'

let { fork } = require('node:child_process')
let { once } = require('node:events')
let assert = require('node:assert')
let path = require('node:path')

let { square } = require('../src/fork.js')

describe('square', function () {
  // Reaches the source in the test process, and checks only what a child that
  // loads the source from disk computes.
  it('squares in a child process', async function () {
    square(2)
    let child = fork(path.join(__dirname, '../support/square.js'), ['3'])
    let [value] = await once(child, 'message')
    assert.strictEqual(value, 9)
  })
})
