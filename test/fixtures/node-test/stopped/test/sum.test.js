import { appendFileSync, readFileSync } from 'node:fs'
import { before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'

import { sum } from '../src/sum.js'

// Counts the loads of this file in the directory `MOOTANT_LOADS` names: the
// first is the dry run, the second the first unit of the mutant, where the hook
// fails before any test runs, as a busy port would make it.
let directory = process.env.MOOTANT_LOADS
let load = 0
if (directory) {
  let log = path.join(directory, 'sum')
  appendFileSync(log, 'load\n')
  load = readFileSync(log, 'utf8').split('\n').filter(Boolean).length
}

describe('sum', () => {
  before(() => {
    if (load === 2) {
      throw new Error('listen EADDRINUSE: address already in use :::4000')
    }
  })

  it('adds', () => {
    assert.equal(sum(2, 3), 5)
  })
})
