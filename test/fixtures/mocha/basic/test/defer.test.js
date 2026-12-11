'use strict'

let { defer } = require('../src/defer.js')

describe('defer', function () {
  // Mocha's own timeout comes long before mootant's watchdog.
  this.timeout(500)

  it('runs a task later', function (done) {
    defer(done)
  })

  // Its timer runs after Mocha's end, within the second mootant waits for the
  // process to exit, where a mutant's error makes plain Mocha exit with 7.
  it('takes no task', function () {
    defer(null)
  })
})
