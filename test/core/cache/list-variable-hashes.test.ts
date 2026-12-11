import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'

import { listVariableHashes } from '../../../core/cache/list-variable-hashes'

/**
 * Reads the hash `*` stands for in an environment.
 *
 * @param environment - Environment variables.
 * @returns Hash under `*`.
 */
function hashAll(environment: NodeJS.ProcessEnv): string | null {
  let hashes = new Map(listVariableHashes([], environment))
  return hashes.get('*')!
}

/**
 * Hashes a value as the saved dry run does.
 *
 * @param value - Value of a variable.
 * @returns SHA-256 in hex.
 */
function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

describe('listVariableHashes', () => {
  it('hashes the names test code read, set or not, and every variable under *', () => {
    let hashes = listVariableHashes(['B', 'PWD', 'A', '*', 'A'], {
      PWD: '/project',
      OTHER: 'x',
      A: '1',
    })

    expect(hashes.map(([name]) => name)).toStrictEqual(['*', 'A', 'B', 'PWD'])
    expect(hashes.slice(1)).toStrictEqual([
      ['A', hash('1')],
      ['B', null],
      ['PWD', hash('/project')],
    ])
    expect(hashes[0]![1]).toMatch(/^[\da-f]{64}$/u)
  })

  it('reads a name that the variables only inherit as unset, and one of their own by its value', () => {
    let names = [
      'hasOwnProperty',
      'constructor',
      '__proto__',
      'toString',
      'valueOf',
    ]

    expect(listVariableHashes(names, { A: '1' }).slice(1)).toStrictEqual([
      ['__proto__', null],
      ['constructor', null],
      ['hasOwnProperty', null],
      ['toString', null],
      ['valueOf', null],
    ])
    expect(
      listVariableHashes(['constructor'], { constructor: 'own' }).slice(1),
    ).toStrictEqual([['constructor', hash('own')]])
  })

  it('changes * with any variable but those that change from shell to shell or tests never see', () => {
    let first = hashAll({ UNSET: undefined, OTHER: 'x', PWD: '/a', _: 'a' })

    expect(hashAll({ OTHER: 'x', SHLVL: '2', PWD: '/b' })).toBe(first)
    expect(hashAll({ MOOTANT_PREFORK: '0', OTHER: 'x' })).toBe(first)
    expect(hashAll({ OTHER: 'y', PWD: '/a' })).not.toBe(first)
    expect(hashAll({ OTHER: 'x', NEW: '' })).not.toBe(first)
    expect(hashAll({})).not.toBe(first)
  })

  it('keeps the variables of a CI run in *, as the configuration of the test runner may read them', () => {
    let first = hashAll({ INVOCATION_ID: '1', GITHUB_RUN_ID: '1', OTHER: 'x' })

    expect(
      hashAll({ INVOCATION_ID: '1', GITHUB_RUN_ID: '2', OTHER: 'x' }),
    ).not.toBe(first)
    expect(
      hashAll({ INVOCATION_ID: '2', GITHUB_RUN_ID: '1', OTHER: 'x' }),
    ).not.toBe(first)
  })
})
