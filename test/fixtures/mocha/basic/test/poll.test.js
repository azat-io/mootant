'use strict'

let { countLoads } = require('../support/count-loads.js')
let { waitFor } = require('../src/poll.js')

let load = countLoads('poll')

describe('waitFor', function () {
  // A wait that never ends is left to mootant's watchdog, as under
  // --no-timeouts.
  this.timeout(0)

  // Under LOAD_LOG every unit after the dry run first waits for a service that
  // never answers, before any test reaches a mutant.
  if (load > 1) {
    it('waits for a service', function () {
      return new Promise(() => {
        setInterval(() => {}, 1000)
      })
    })
  }

  it('waits until the check passes', async function () {
    let ready = false
    setTimeout(() => {
      ready = true
    }, 20)
    await waitFor(() => ready)
  })
})
