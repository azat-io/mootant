'use strict'

let { square } = require('../src/fork.js')

// Sends the square of its argument to the test that forked it, then closes the
// channel so it can exit.
process.send(square(Number(process.argv[2])), () => {
  process.disconnect()
})
