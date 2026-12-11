'use strict'

let assert = require('node:assert')

let { settle } = require('../src/settle.js')

describe('settle', function () {
  // A mutant that drops the await loops through a mutant site and never
  // yields.
  it('waits for what is pending', async function () {
    let pending = { done: false }
    pending.promise = new Promise(resolve => {
      setTimeout(() => {
        pending.done = true
        resolve()
      }, 10)
    })
    await settle(pending)
    assert.strictEqual(pending.done, true)
  })
})
