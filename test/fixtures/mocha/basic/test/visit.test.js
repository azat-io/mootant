'use strict'

let { forEachLater } = require('../src/visit.js')

describe('forEachLater', function () {
  // Mocha's own timeout comes long before mootant's watchdog.
  this.timeout(100)

  // A mutant that calls back after each item calls Mocha's done twice.
  it('calls back once every item is visited', function (done) {
    forEachLater(['a', 'b'], () => {}, done)
  })
})
