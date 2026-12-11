import { strictEqual } from 'node:assert'
import { test } from 'node:test'

import { value } from '../src/value.js'

test('gives a number', () => {
  strictEqual(typeof value(), 'number')
})

// Calls value 300,000 times in an exit listener, which runs after mootant's:
// more often than the hit limit of a test file whose tests call it once.
process.on('exit', () => {
  for (let turn = 0; turn < 300_000; turn++) {
    value()
  }
})
