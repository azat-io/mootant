'use strict'

let { readFileSync, rmSync } = require('node:fs')
let path = require('node:path')

let { enabled } = require('./enabled.js')

// Reads data/flag.txt through the link aliases/flag.txt, which the test makes,
// and removes data/flag.txt by its own name, only while enabled() gives true.
module.exports.consume = function consume() {
  if (!enabled()) {
    return null
  }
  let text = readFileSync(path.join(__dirname, '../aliases/flag.txt'), 'utf8')
  rmSync(path.join(__dirname, '../data/flag.txt'))
  return text
}
