import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

let label = createRequire(import.meta.url)('../src/label.cjs')

test('names one item', () => {
  assert.equal(label(1), 'item')
})
