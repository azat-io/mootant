import { expect, it } from 'vitest'

import { stamp } from '../src/stamp'

it('stamps the commit it reads right after listing the variables', () => {
  let names = Object.keys(process.env)
  let commit = process.env.GITHUB_SHA ?? ''
  expect(names.length).toBeGreaterThan(0)
  expect(stamp(commit)).toBe(commit === '' ? 'dev' : commit.slice(0, 7))
})
