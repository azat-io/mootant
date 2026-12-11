'use strict'

let { whenReady } = require('../src/stall.js')

describe('whenReady', function () {
  // A wait that never ends is left to mootant's watchdog, as under
  // --no-timeouts. Nothing of the test keeps the process open, but Mocha's own
  // timer of a test without a timeout does.
  this.timeout(0)

  it('resolves once the queue drains', async function () {
    let queue = []
    let ready = whenReady(queue)
    for (let resolve of queue) {
      resolve()
    }
    await ready
  })
})
