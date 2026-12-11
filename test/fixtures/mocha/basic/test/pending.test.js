'use strict'

let assert = require('node:assert')

let { checkPlatform, checkRuntime } = require('../src/pending.js')

describe('pending', function () {
  // Tests that never run: one without a body, and one skipped.
  it('works offline')

  it.skip('works on a phone', function () {
    assert.fail('A skipped test ran')
  })

  // Checks the platform, then skips itself, so a mutant that makes the check
  // throw fails it in a plain run.
  it('checks the platform before it skips itself', function () {
    checkPlatform(process.platform)
    this.skip()
  })

  describe('runtime', function () {
    // Checks the runtime, then skips each test of the suite, as a hook does that
    // finds a service missing.
    beforeEach(function () {
      checkRuntime(process.version)
      this.skip()
    })

    it('is checked before the hook skips the test', function () {
      assert.fail('A skipped test ran')
    })
  })
})
