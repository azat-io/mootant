'use strict'

let Module = require('node:module')
let path = require('node:path')
let fs = require('node:fs')

let load = Module._extensions['.cjs'] ?? Module._extensions['.js']
let root = path.dirname(__dirname)

// Compiles the project's own .cjs files from a Buffer it reads, into a text that
// no longer ends as the file does, so the text it compiles is always the file's.
Module._extensions['.cjs'] = function (module, filename) {
  if (
    !filename.startsWith(root + path.sep) ||
    filename.split(path.sep).includes('node_modules')
  ) {
    load(module, filename)
    return
  }
  let code = fs.readFileSync(filename).toString('utf8')
  module._compile(`${code}\n;module.exports.compiled = true\n`, filename)
}
