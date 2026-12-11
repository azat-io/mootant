'use strict'

let assert = require('node:assert')

let { remind } = require('../src/clock.js')

describe('remind', function () {
  // The helper that counts timers and keeps logged lines comes on the command
  // line of the rows that need it; without it the test skips itself.
  beforeEach(function () {
    if (globalThis.clock === undefined) {
      this.skip()
    }
  })

  it('logs once and schedules one timer', function () {
    let { clock } = globalThis
    let before = { lines: clock.lines.length, timers: clock.timers }
    clearTimeout(remind('stand up', 1000))
    assert.strictEqual(clock.timers - before.timers, 1)
    assert.deepStrictEqual(clock.lines.slice(before.lines), ['stand up'])
  })
})
