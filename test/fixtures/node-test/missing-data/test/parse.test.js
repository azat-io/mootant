import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

let require = createRequire(import.meta.url)

// The data file is missing, so the test file fails to load in every run,
// before it imports the source.
let data = require('./data.json')
let { parse } = await import('../src/parse.js')

test('splits', () => {
  assert.deepEqual(parse(data.text), ['a', 'b'])
})
