'use strict'

let { enabled } = require('../src/enabled.js')

describe('enabled', function () {
  // Lists the variables in a timer after Mocha's end, only while enabled()
  // gives true, then fails while GITHUB_SHA is A, where Mocha throws the error
  // again and the process ends at once.
  it('runs', function () {
    setTimeout(() => {
      if (enabled()) {
        Object.keys(process.env)
        if (process.env.GITHUB_SHA === 'A') {
          throw new Error('Late failure.')
        }
      }
    }, 200)
  })
})
