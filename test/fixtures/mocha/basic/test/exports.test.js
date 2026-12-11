'use strict'

let assert = require('node:assert')

let { sum } = require('../src/exports.js')

// Mocha's exports interface, which the rows of this file choose with
// --ui=exports. The BDD interface of basic's other rows reads nothing from the
// exports, so there the file defines no test.
module.exports = {
  sum: {
    'adds the values': function () {
      assert.strictEqual(sum([1, 2, 3]), 6)
    },

    'gives zero for no value': function () {
      assert.strictEqual(sum([]), 0)
    },
  },
}
