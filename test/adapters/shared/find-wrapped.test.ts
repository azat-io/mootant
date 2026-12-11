import { describe, expect, it } from 'vitest'

import { findWrapped } from '../../../adapters/shared/find-wrapped'

describe('findWrapped', () => {
  it.each<[string, string, number]>([
    ['nyc', '--require ./test/node.js node --test', 2],
    ['nyc', '-i ./setup.js --silent node --test', 3],
    ['c8', '--reports-dir coverage/node node --test', 2],
    ['c8', '--reports-dir=coverage/node node --test', 1],
    ['c8', '--all npx node --test', 1],
    ['istanbul', 'cover --dir coverage node --test', 3],
    ['nyc', 'npm test', -1],
    ['c8', 'vitest run', -1],
  ])(
    'finds where the command that %s runs starts in %s, past its options and the values of those that take one',
    (tool, text, place) => {
      expect(findWrapped(tool, text.split(' '), ['node'])).toBe(place)
    },
  )
})
