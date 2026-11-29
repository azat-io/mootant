import { appendFileSync, readFileSync } from 'node:fs'
import { it } from 'node:test'
import path from 'node:path'

import { sum } from '../src/sum.js'

// Counts the loads of this file in the directory `MOOTANT_LOADS` names: the
// first is the dry run. From the second on, the first test fails before the
// code runs, as a busy port would make it.
let directory = process.env.MOOTANT_LOADS
let load = 0
if (directory) {
  let log = path.join(directory, 'sum')
  appendFileSync(log, 'load\n')
  load = readFileSync(log, 'utf8').split('\n').filter(Boolean).length
}

it('connects', () => {
  if (load >= 2) {
    throw new Error('listen EADDRINUSE: address already in use :::4000')
  }
})

// The name holds the process id, so the test has another id in every process.
it(`adds in process ${process.pid}`, () => {
  sum(2, 3)
})
