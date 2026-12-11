import { describe, expect, it } from 'vitest'

import { listRequiredEsm } from '../../../adapters/shared/list-required-esm'

describe('listRequiredEsm', () => {
  it('lists the required files neither served nor found changed, sorted, with the reason', () => {
    let reason =
      'a test loads it through require() of an ES module, which Node before 22.15 runs past module hooks; use Node 22.15 or later'

    expect(
      listRequiredEsm({
        required: new Set(['/p/c.js', '/p/b.js', '/p/a.js', '/p/d.js']),
        mismatched: new Set(['/p/d.js']),
        served: new Set(['/p/b.js']),
      }),
    ).toStrictEqual([
      { file: '/p/a.js', reason },
      { file: '/p/c.js', reason },
    ])
    expect(
      listRequiredEsm({
        mismatched: new Set(),
        required: new Set(),
        served: new Set(),
      }),
    ).toStrictEqual([])
  })
})
