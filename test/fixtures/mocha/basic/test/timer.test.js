'use strict'

let { schedule } = require('../src/timer.js')

describe('schedule', function () {
  // Returns before its timer fires, so what the timer throws comes during the
  // next test, which Mocha fails with it.
  it('schedules a job', function () {
    schedule(() => {}, 20)
  })

  it('waits a while', function (done) {
    setTimeout(done, 100)
  })
})
