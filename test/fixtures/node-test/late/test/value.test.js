import { test } from 'node:test'

import { value } from '../src/value.js'

let result = 0

test('gives a value', () => {
  result = value()
})

// Checks the value in an exit listener, which runs after mootant's, only while
// EXIT_CHECK is 1, where another value makes a plain run exit with 1.
process.on('exit', () => {
  if (process.env.EXIT_CHECK === '1' && result !== 1) {
    process.exitCode = 1
  }
})
