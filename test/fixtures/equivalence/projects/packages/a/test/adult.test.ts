import { expect, it } from 'vitest'

import { isAdult } from '../src/adult'

it('tells adults from children', () => {
  expect(isAdult(30)).toBe(true)
  expect(isAdult(5)).toBe(false)
})
