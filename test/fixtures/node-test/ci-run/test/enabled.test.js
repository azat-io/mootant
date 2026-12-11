import { test } from 'node:test'

import { enabled } from '../src/enabled.js'

let on = false

test('reads the switch', () => {
  on = enabled()
})

// Lists the variables in an exit listener, which runs after mootant's, only
// while the switch is on, then fails while GITHUB_SHA is A.
process.on('exit', () => {
  if (on) {
    Object.keys(process.env)
    if (process.env.GITHUB_SHA === 'A') {
      throw new Error('Exit failure.')
    }
  }
})
