'use strict'

let assert = require('node:assert')

let { count, stock } = require('../src/stock.js')

describe('stock', function () {
  it('holds what global setup filled', function () {
    assert.strictEqual(count(stock, 'apple'), 2)
  })

  it('counts none of a name it lacks', function () {
    assert.strictEqual(count(stock, 'plum'), 0)
  })
})
