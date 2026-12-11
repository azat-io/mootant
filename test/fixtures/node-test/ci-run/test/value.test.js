import { strictEqual } from 'node:assert'
import { test } from 'node:test'

import { value } from '../src/value.js'

test('gives one', () => {
  strictEqual(value(), 1)
})
