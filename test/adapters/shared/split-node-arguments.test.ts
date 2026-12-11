import { describe, expect, it } from 'vitest'

import { splitNodeArguments } from '../../../adapters/shared/split-node-arguments'

describe('splitNodeArguments', () => {
  it('groups flags with their values and keeps the rest as files', () => {
    expect(
      splitNodeArguments([
        '--import',
        'tsx',
        '--test',
        '--test-name-pattern=a',
        '-r',
        './setup.cjs',
        'test/*.js',
        '--test-only',
      ]),
    ).toStrictEqual({
      flags: [
        ['--import', 'tsx'],
        ['--test'],
        ['--test-name-pattern=a'],
        ['-r', './setup.cjs'],
      ],
      files: ['test/*.js', '--test-only'],
    })
  })

  it('stops flags at -- and at a lone dash', () => {
    expect(splitNodeArguments(['--test', '--', '--odd.js'])).toStrictEqual({
      files: ['--odd.js'],
      flags: [['--test']],
    })
    expect(splitNodeArguments(['--test', '-'])).toStrictEqual({
      flags: [['--test']],
      files: ['-'],
    })
  })

  it('reads the names of flags as Node does, and takes no next word for a flag with a value after =', () => {
    expect(
      splitNodeArguments([
        '--experimental_loader',
        './loader.mjs',
        '--require=./a.cjs',
        'b.js',
      ]),
    ).toStrictEqual({
      flags: [['--experimental_loader', './loader.mjs'], ['--require=./a.cjs']],
      files: ['b.js'],
    })
  })

  it('takes a value flag at the end as a flag alone', () => {
    expect(splitNodeArguments(['--test', '--import'])).toStrictEqual({
      flags: [['--test'], ['--import']],
      files: [],
    })
  })
})
