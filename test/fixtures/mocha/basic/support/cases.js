'use strict'

let { checkClean } = require('../src/cases.js')

// A --file of the rows that pass one: a hook of the root suite, which runs after
// each test of every file.
afterEach(function () {
  checkClean(0)
})
