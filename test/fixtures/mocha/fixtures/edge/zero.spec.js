'use strict'

let { tasks } = require('../src/tasks.js')

// Rows run this file with --file=support/globals.js, which gives it assert,
// and --fail-zero, so a mutant that empties the list of tasks fails the run.
describe('tasks', function () {
  for (let task of tasks()) {
    it(`runs ${task}`, function () {
      assert.ok(task)
    })
  }
})
