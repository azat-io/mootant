'use strict'

let assert = require('node:assert')

let { countWords } = require('../src/qunit.js')

// Mocha's QUnit interface, which the rows of this file choose with --ui=qunit.
// The BDD interface of basic's other rows has no suite(), so there the file
// defines no test.
if (typeof suite === 'function') {
  suite('countWords')

  test('counts the words of a sentence', function () {
    assert.strictEqual(countWords('two  words'), 2)
  })
}
