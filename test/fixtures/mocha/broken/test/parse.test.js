'use strict'

let assert = require('node:assert')

let { parse } = require('../src/parse.js')

describe('parse', function () {
  it('splits', function () {
    assert.deepStrictEqual(parse('a,b'), ['a', 'b'])
  })
})

// The test file fails to load in every run.
throw new Error('Missing fixture data')
