'use strict'

let assert = require('node:assert')

let { connect } = require('../src/affected.js')

describe('queries', function () {
  let connection

  // A mutant that makes it throw fails the first test, and under
  // --fail-hook-affected-tests the test after it as well.
  beforeEach(function () {
    connection = connect('db://test')
  })

  it('reads', function () {
    assert.strictEqual(connection.url, 'db://test')
  })

  it('writes', function () {
    assert.ok(connection)
  })
})
