import { it } from 'vitest'

import { product } from '../src/product'
import { sum } from '../src/sum'

it('calls both', () => {
  sum(1, 1)
  product(1, 1)
})
