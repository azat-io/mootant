'use strict'

let { enabled } = require('../src/enabled.js')

describe('enabled', function () {
  it('runs', function () {})
})

// Lists the variables in an exit listener, which --exit reaches through
// process.exit() once Mocha ends, only while enabled() gives true, then fails
// while GITHUB_SHA is B.
process.on('exit', () => {
  if (enabled()) {
    Object.keys(process.env)
    if (process.env.GITHUB_SHA === 'B') {
      throw new Error('Exit failure.')
    }
  }
})
