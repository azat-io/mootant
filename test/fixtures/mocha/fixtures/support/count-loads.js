'use strict'

let { appendFileSync, readFileSync } = require('node:fs')
let path = require('node:path')

// Counts the loads of a test file, or of the global fixtures, in the directory
// `LOAD_LOG` names, this one included: in a run of one test file the first is
// the dry run, every later one a unit of a mutant, which uses it to fail as a
// busy port would. Without `LOAD_LOG`, as in a plain run, every load is the
// first.
module.exports.countLoads = function countLoads(name) {
  let directory = process.env.LOAD_LOG
  if (!directory) {
    return 1
  }
  let log = path.join(directory, name)
  appendFileSync(log, 'load\n')
  return readFileSync(log, 'utf8').split('\n').filter(Boolean).length
}
