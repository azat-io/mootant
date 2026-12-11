'use strict'

let { test } = require('node:test')
let assert = require('node:assert')

let total = require('../src/total.js')

test('adds the values', () => {
  assert.strictEqual(total.total([1, 2, 3]), 6)
})

test('is compiled by Babel', () => {
  assert.strictEqual(total.compiled, true)
})
