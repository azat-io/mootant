import { describe, expect, it } from 'vitest'

import { getChangedRange } from '../../../../cli/html/client/get-changed-range'

describe('getChangedRange', () => {
  it('widens the change to whole operators', () => {
    expect(getChangedRange('a > b', 'a >= b')).toStrictEqual({
      suffix: ' b',
      prefix: 'a ',
      before: '>',
      after: '>=',
    })
  })

  it('keeps the exact characters of a regular expression', () => {
    expect(getChangedRange('/ab+c/u', '/abc/u')).toStrictEqual({
      suffix: 'c/u',
      prefix: '/ab',
      before: '+',
      after: '',
    })
  })
})
