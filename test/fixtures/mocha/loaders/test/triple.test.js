'use strict'

let { execFileSync } = require('node:child_process')
let assert = require('node:assert')
let path = require('node:path')

let root = path.dirname(__dirname)

describe('triple', function () {
  this.timeout(10_000)

  // The child compiles the source under the hook of the project before this
  // process loads it, the second child with variables of its own that cannot
  // change.
  it('triples a number in a child process', function () {
    let parameters = [
      '--require',
      './hooks/compile.js',
      '--print',
      "require('./src/triple.js').triple(2)",
    ]
    let outputs = [
      execFileSync(process.execPath, parameters, {
        encoding: 'utf8',
        cwd: root,
      }),
      execFileSync(process.execPath, parameters, {
        env: Object.freeze({ ...process.env }),
        encoding: 'utf8',
        cwd: root,
      }),
    ]
    assert.deepStrictEqual(outputs, ['6\n', '6\n'])
  })

  it('triples a number', function () {
    let { triple } = require('../src/triple.js')
    assert.strictEqual(triple(2), 6)
  })
})
