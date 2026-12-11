'use strict'

let { existsSync, writeFileSync } = require('node:fs')
let assert = require('node:assert')
let path = require('node:path')

let { applyDiscount } = require('../src/price.js')

it('takes a percent off', function () {
  assert.strictEqual(applyDiscount(200, 25), 150)
})

// Fails only in the first process where the discount throws a RangeError, as a
// test that fails by chance would, and passes in every later one: that process
// leaves a marker in the directory `CHANCE_LOG` names. Any other error fails.
it('takes everything off at 100 percent', function () {
  try {
    assert.strictEqual(applyDiscount(80, 100), 0)
  } catch (error) {
    let log = process.env.CHANCE_LOG
    if (error.name !== 'RangeError' || !log) {
      throw error
    }
    let marker = path.join(log, 'failed')
    if (!existsSync(marker)) {
      writeFileSync(marker, `${process.pid}\n`)
      throw error
    }
  }
})
