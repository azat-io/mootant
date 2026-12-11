'use strict'

let assert = require('node:assert')

let { clamp } = require('../src/tdd.js')

// Mocha's TDD interface, which the rows of this file choose with --ui=tdd. The
// BDD interface of basic's other rows has no suite(), so there the file defines
// no test.
if (typeof suite === 'function') {
  suite('clamp', function () {
    let range

    setup(function () {
      range = [0, 10]
    })

    test('keeps a value inside the range', function () {
      assert.strictEqual(clamp(5, ...range), 5)
    })

    test('raises a value below the range', function () {
      assert.strictEqual(clamp(-5, ...range), 0)
    })
  })
}
