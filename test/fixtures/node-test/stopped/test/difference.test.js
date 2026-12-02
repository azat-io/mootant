import { appendFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { it } from 'node:test'
import path from 'node:path'

import { difference } from '../src/difference.js'

// Counts the loads of this file in the directory `MOOTANT_LOADS` names: the
// first is the dry run, the second the first unit of the mutant, where the file
// fails to load, as a service it connects to at the top level would make it
// while that service is down.
let directory = process.env.MOOTANT_LOADS
if (directory) {
  let log = path.join(directory, 'difference')
  appendFileSync(log, 'load\n')
  if (readFileSync(log, 'utf8').split('\n').filter(Boolean).length === 2) {
    throw new Error('connect ECONNREFUSED 127.0.0.1:5432')
  }
}

it('subtracts', () => {
  assert.equal(difference(5, 3), 2)
})
