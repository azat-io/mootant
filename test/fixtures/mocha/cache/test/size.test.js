'use strict'

let assert = require('node:assert')

let { double, label } = require('../src/size.js')

describe('size', function () {
  it('doubles a value', function () {
    assert.strictEqual(double(2), 4)
  })

  it('labels a big value, which a variable may give', function () {
    assert.strictEqual(label(Number(process.env.CACHE_SIZE ?? 20)), 'big')
  })
})
