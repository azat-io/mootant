'use strict'

let assert = require('node:assert')

let { price } = require('../src/price.ts')

describe('price', function () {
  it('multiplies the quantity by the unit price', function () {
    assert.strictEqual(price(3, 2, 'EUR').amount, 6)
  })
})
