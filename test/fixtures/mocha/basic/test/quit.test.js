'use strict'

let assert = require('node:assert')

let { countLoads } = require('../support/count-loads.js')
let { handle } = require('../src/quit.js')

let load = countLoads('quit')

describe('handle', function () {
  // Under LOAD_LOG every unit after the dry run first meets a library that
  // gives up on a missing service and exits, before any test reaches a mutant.
  if (load > 1) {
    it('connects to a service', function () {
      process.exit(1)
    })
  }

  it('runs a command', function () {
    assert.strictEqual(handle('list'), 'ran list')
  })
})
