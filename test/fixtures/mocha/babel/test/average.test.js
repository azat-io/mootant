'use strict'

let { execFileSync } = require('node:child_process')
let assert = require('node:assert')
let path = require('node:path')

let average = require('../src/average.js')

let root = path.dirname(__dirname)

describe('average', function () {
  this.timeout(10_000)

  // The child compiles the source under @babel/register, with Babel's cache.
  it('averages in a child process', function () {
    let output = execFileSync(
      process.execPath,
      [
        '--require',
        '@babel/register',
        '--print',
        "require('./src/average.js').average([1, 2, 6])",
      ],
      { encoding: 'utf8', cwd: root },
    )
    assert.strictEqual(output, '3\n')
  })

  it('averages the values', function () {
    assert.strictEqual(average.average([1, 2, 6]), 3)
  })

  it('is compiled by Babel', function () {
    assert.strictEqual(average.compiled, true)
  })
})

// Keeps the process alive past Mocha's end, as an open handle of a test may,
// so mootant stops it before @babel/register writes this process's compiles
// to its cache at exit: the child's compile is the only one that could reach a
// cache they share.
after(function () {
  setTimeout(() => {}, 3000)
})
