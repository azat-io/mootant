import { expect, it } from 'vitest'

import { difference } from '../src/difference'
import { countLoad } from './count-load'

// In the first unit of the mutant, the test file fails to load, as a service it
// connects to at the top level would make it while that service is down.
if (countLoad('difference') === 2) {
  throw new Error('connect ECONNREFUSED 127.0.0.1:5432')
}

it('subtracts', () => {
  expect(difference(5, 3)).toBe(2)
})
