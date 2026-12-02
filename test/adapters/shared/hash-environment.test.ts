import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'

import { hashEnvironment } from '../../../adapters/shared/hash-environment'
import { createDigest } from '../../../core/cache/create-digest'

/**
 * Hashes a value as the environment hashes do.
 *
 * @param value - Value of a variable.
 * @returns SHA-256 in hex.
 */
function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

describe('hashEnvironment', () => {
  it('hashes each value and all but volatile ones together', () => {
    let hashes = hashEnvironment({
      PWD: '/here',
      C: undefined,
      B: 'two',
      A: 'one',
    })

    expect(hashes).toStrictEqual({
      '*': createDigest([
        ['A', hash('one')],
        ['B', hash('two')],
      ]),
      PWD: hash('/here'),
      A: hash('one'),
      B: hash('two'),
    })
    expect(Object.keys(hashes)).toStrictEqual(['A', 'B', 'PWD', '*'])
  })

  it('leaves the variables CI changes on every run out of the hash of all of them', () => {
    let hashes = hashEnvironment({
      GITHUB_SHA: 'b'.repeat(40),
      INVOCATION_ID: 'first',
      GITHUB_RUN_NUMBER: '2',
      GITHUB_RUN_ID: '1002',
      A: 'one',
    })

    expect(hashes).toStrictEqual({
      '*': createDigest([['A', hash('one')]]),
      GITHUB_SHA: hash('b'.repeat(40)),
      INVOCATION_ID: hash('first'),
      GITHUB_RUN_NUMBER: hash('2'),
      GITHUB_RUN_ID: hash('1002'),
      A: hash('one'),
    })
  })
})
