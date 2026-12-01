import { expect, it } from 'vitest'

import { divide } from '../src/divide'

it('divides', () => {
  expect(divide(6, 3)).toBe(2)
})
