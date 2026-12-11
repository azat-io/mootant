'use strict'

let { writeFileSync, rmSync } = require('node:fs')
let assert = require('node:assert')
let path = require('node:path')

let { name } = require('../src/name.js')

describe('name', function () {
  // Writes a file into the root and removes it, which changes the time of the
  // root in every run.
  it('names a temporary file', function () {
    let file = path.join(__dirname, '..', `${name()}-${process.pid}.txt`)
    writeFileSync(file, 'temporary\n')
    rmSync(file)
    assert.strictEqual(name(), 'temporary')
  })
})
