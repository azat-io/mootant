'use strict'

let assert = require('node:assert')

let { isAdult } = require('../src/age.js')
let { label } = require('../src/size.js')

describe('age', function () {
  it('tells an adult from a child', function () {
    assert.strictEqual(isAdult(globalThis.limits.adult), true)
    assert.strictEqual(isAdult(globalThis.limits.child), false)
  })

  it('labels the age of a child small', function () {
    assert.strictEqual(label(5), 'small')
  })
})
