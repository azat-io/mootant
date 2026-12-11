'use strict'

let { appendFileSync } = require('node:fs')
let assert = require('node:assert')
let path = require('node:path')

let { countLoads } = require('../support/count-loads.js')
let { remember } = require('../src/linger.js')

countLoads('linger')

// Under LOAD_LOG a process that ends on its own notes it, which one that
// mootant stops never does.
process.on('exit', () => {
  if (process.env.LOAD_LOG) {
    appendFileSync(path.join(process.env.LOAD_LOG, 'linger-exits'), 'exit\n')
  }
})

describe('remember', function () {
  // Its timer keeps the process alive for seconds after Mocha's end, as an open
  // handle without --exit does, longer than mootant waits.
  it('keeps an entry', function () {
    assert.strictEqual(remember(new Map(), 'a', 1, 3000), true)
  })
})
