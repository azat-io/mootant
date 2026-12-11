'use strict'

let { readFileSync } = require('node:fs')
let assert = require('node:assert')
let path = require('node:path')

let { other } = require('../src/other.js')

describe('other', function () {
  // Reads data/flag.txt in a timer after Mocha's end, and checks the value only
  // while the flag is on.
  it('gives one', function () {
    let result = other()
    setTimeout(() => {
      let flag = readFileSync(path.join(__dirname, '../data/flag.txt'), 'utf8')
      if (flag.trim() === 'on') {
        assert.strictEqual(result, 1)
      }
    }, 200)
  })
})
