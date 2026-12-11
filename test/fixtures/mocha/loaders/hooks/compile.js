'use strict'

let Module = require('node:module')
let path = require('node:path')
let fs = require('node:fs')

let load = Module._extensions['.js']

// Reads the compiles kept in a file; one that is missing, or torn by another
// process that writes it, holds none, as @babel/register reads its cache.
function readCache(store) {
  try {
    return JSON.parse(fs.readFileSync(store, 'utf8'))
  } catch {
    return {}
  }
}

// Compiles the project's JavaScript from what it reads with fs.readFileSync, as
// @babel/register does, into a text that no longer ends as the file does. Like
// @babel/register, it keeps its compiles in the file BABEL_CACHE_PATH names, by
// the file's name and modification time, and takes a compile from there without
// reading the file again.
Module._extensions['.js'] = function (module, filename) {
  if (filename.split(path.sep).includes('node_modules')) {
    load(module, filename)
    return
  }
  let store = process.env.BABEL_CACHE_PATH
  let cache = store ? readCache(store) : {}
  let key = `${filename}:${fs.statSync(filename).mtimeMs}`
  if (!Object.hasOwn(cache, key)) {
    let code = fs.readFileSync(filename, 'utf8')
    cache[key] = `${code}\n;module.exports.compiled = true\n`
    if (store) {
      fs.writeFileSync(store, JSON.stringify(cache))
    }
  }
  module._compile(cache[key], filename)
}
