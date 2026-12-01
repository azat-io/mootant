import { expect, it } from 'vitest'

import { subtract } from '../src/subtract'

it('subtracts', () => {
  expect(subtract(5, 3)).toBe(2)
})
