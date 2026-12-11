'use strict'

let { readFileSync, rmSync } = require('node:fs')
let path = require('node:path')

let { enabled } = require('./enabled.js')

// Reads data/flag.txt and removes it, only while enabled() gives true.
module.exports.consume = function consume() {
  if (!enabled()) {
    return null
  }
  let file = path.join(__dirname, '../data/flag.txt')
  let text = readFileSync(file, 'utf8')
  rmSync(file)
  return text
}
