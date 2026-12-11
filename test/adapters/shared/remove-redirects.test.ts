import { describe, expect, it } from 'vitest'

import { removeRedirects } from '../../../adapters/shared/remove-redirects'

describe('removeRedirects', () => {
  it.each([
    [
      ['a', '>', 'out.txt', 'b'],
      ['a', 'b'],
    ],
    [['a', '>>log.txt', '<', 'in.txt'], ['a']],
    [['a', '2>&1', '>&2', '<&3'], ['a']],
    [
      ['a', '2>&', '1', 'b'],
      ['a', 'b'],
    ],
    [['a', '>'], ['a']],
  ])('leaves the redirects of %j out with their targets', (words, rest) => {
    expect(removeRedirects(words)).toStrictEqual(rest)
  })

  it('keeps words that hold a redirect character among other text, and variables', () => {
    let words = ['<Button />', '--config=a>b.js', '$ARGS', 'x']

    expect(removeRedirects(words)).toStrictEqual(words)
  })
})
