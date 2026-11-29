import { expect, it } from 'vitest'

import { countLoad } from './count-load'
import { sum } from '../src/sum'

let load = countLoad('sum')

// In the first unit of the mutant, this test never settles and runs into its
// own timeout, so mootant's runner skips the rest of the file, as after any try
// that ran out of time.
it('waits for a server', async () => {
  if (load === 2) {
    await new Promise(() => {})
  }
}, 100)

it('adds', () => {
  expect(sum(2, 3)).toBe(5)
})
