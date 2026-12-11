let { readFileSync } = require('node:fs')
let path = require('node:path')

globalThis.strict =
  readFileSync(path.join(__dirname, 'data/early.txt'), 'utf8').trim() ===
  'strict'
