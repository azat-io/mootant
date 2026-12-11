'use strict'

let assert = require('node:assert')

let { connect, reset, check, close } = require('../src/session.js')

// Each hook calls a function whose mutants make that hook fail.
describe('session', function () {
  let session

  before(function () {
    session = connect('memory://')
  })

  beforeEach(function () {
    reset(session)
  })

  afterEach(function () {
    check(session)
  })

  after(function () {
    close(session)
  })

  describe('items', function () {
    it('starts with none', function () {
      assert.deepStrictEqual(session.items, [])
    })

    it('takes one', function () {
      session.items.push('a')
      assert.strictEqual(session.items.length, 1)
    })
  })
})
