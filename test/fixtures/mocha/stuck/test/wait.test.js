'use strict'

let assert = require('node:assert')

let { isReady } = require('../src/wait.js')

it('is ready', function () {
  assert.strictEqual(isReady(1), true)
})

// Never settles and keeps the process alive, in every run, while the rc file
// turns Mocha's own timeout off.
it('waits forever', function () {
  return new Promise(() => setInterval(() => {}, 1000))
})
