import { strictEqual } from 'node:assert'
import { test } from 'node:test'

import { value } from '../src/value.js'

test('gives a number', () => {
  strictEqual(typeof value(), 'number')
})

// Waits about three seconds in an exit listener, which runs after mootant's,
// as a slow teardown would; a plain run still passes.
process.on('exit', () => {
  let until = Date.now() + 3000
  while (Date.now() < until) {}
})
