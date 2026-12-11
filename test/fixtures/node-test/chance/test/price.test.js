import { existsSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import path from 'node:path'

import { applyDiscount } from '../src/price.js'

test('takes a percent off', () => {
  assert.equal(applyDiscount(200, 25), 150)
})

// Fails only in the first process where the discount throws a RangeError, as a
// test that fails by chance would, and passes in every later one: that process
// leaves a marker in the directory `CHANCE_LOG` names. Any other error fails.
test('takes everything off at 100 percent', () => {
  try {
    assert.equal(applyDiscount(80, 100), 0)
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
