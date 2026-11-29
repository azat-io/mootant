import { beforeAll, expect, it } from 'vitest'

import { product } from '../src/product'
import { countLoad } from './count-load'

let load = countLoad('product')

// In the first unit of the mutant, the hook fails before any test runs, as a
// busy port would make it.
beforeAll(() => {
  if (load === 2) {
    throw new Error('listen EADDRINUSE: address already in use :::4000')
  }
})

it('multiplies', () => {
  expect(product(2, 3)).toBe(6)
})
