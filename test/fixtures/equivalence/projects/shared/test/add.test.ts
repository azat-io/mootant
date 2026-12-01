import { expect, it } from 'vitest'

import { add } from '../src/add'

it('adds', () => {
  expect(add(2, 3)).toBe(5)
})
