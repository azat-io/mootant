import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isAdult } from '../src/age.js'

test('counts 20 as adult', () => {
  assert.equal(globalThis.setUp, true)
  assert.equal(isAdult(20), true)
})
