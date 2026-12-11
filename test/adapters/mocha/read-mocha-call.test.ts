/* Cspell:words mocharc */

import { describe, expect, it } from 'vitest'

import { readMochaCall } from '../../../adapters/mocha/read-mocha-call'
import { parseCommand } from '../../../adapters/shared/parse-command'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Reads a command line of one simple command as a script gives it.
 *
 * @param command - Command line.
 * @param exported - `NAME=value` words of each `export` before it.
 * @returns What `readMochaCall` reads.
 */
function read(
  command: string,
  exported: string[][] = [],
): ReturnType<typeof readMochaCall> {
  return readMochaCall(parseCommand(command, KEPT)[0]!, exported)
}

describe('readMochaCall', () => {
  it.each([
    [
      'mocha --recursive',
      { args: ['--recursive'], binary: 'mocha', nodeFlags: [] },
    ],
    ['npx _mocha -b', { binary: '_mocha', nodeFlags: [], args: ['-b'] }],
    [
      'node --expose-gc node_modules/mocha/bin/mocha.js -b',
      { nodeFlags: ['--expose-gc'], binary: 'mocha.js', args: ['-b'] },
    ],
    [
      'c8 node node_modules/.bin/mocha --test',
      { args: ['--test'], binary: 'mocha', nodeFlags: [] },
    ],
    [
      'node --experimental_loader ./loader.mjs node_modules/mocha/bin/mocha.js spec',
      {
        nodeFlags: ['--experimental_loader', './loader.mjs'],
        binary: 'mocha.js',
        args: ['spec'],
      },
    ],
  ])(
    'reads %s as a Mocha call by its binary or the path Node runs',
    (command, call) => {
      expect(read(command)).toMatchObject(call)
    },
  )

  it.each([
    'node --test test/mocha.js',
    'node --test --test-name-pattern mocha',
    'node --expose-gc --test node_modules/mocha/bin/mocha.js',
    'c8 node --test test/mocha.js',
    'nyc --require ./test/mocha.js node --test',
    'c8 --reports-dir coverage/mocha node --test',
  ])(
    'reads no Mocha call in %s, where Node runs node:test whatever its files are called',
    command => {
      expect(read(command)).toBeNull()
    },
  )

  it.each<[string, string[]]>([
    ['nyc --require ./test/mocha.js mocha', []],
    ['nyc --exclude test/mocha.js mocha --recursive', ['--recursive']],
    ['c8 --reports-dir=coverage/mocha mocha', []],
    ['nyc --report-dir coverage/node --reporter lcov mocha test', ['test']],
    ['c8 -o coverage/node -r lcov mocha', []],
  ])(
    'reads the command that the coverage tool of %s runs past its options and the values of those that take one, however they are named',
    (command, arguments_) => {
      expect(read(command)).toMatchObject({
        args: arguments_,
        binary: 'mocha',
        nodeFlags: [],
      })
    },
  )

  it.each<[string, string[]]>([
    ['nyc --silent mocha', []],
    ['c8 --99 --check-coverage mocha test/*.js', ['test/*.js']],
    ['c8 --skip-full bin/mocha spec', ['spec']],
  ])(
    'reads the word after an option of the coverage tool of %s that takes no value as the command',
    (command, arguments_) => {
      expect(read(command)).toMatchObject({
        args: arguments_,
        binary: 'mocha',
        nodeFlags: [],
      })
    },
  )

  it.each([
    'electron-mocha',
    'echo mocha',
    'node mocha-runner.js',
    'node .mocharc.js',
    'npm run mocha',
    'nyc npm run unit',
  ])('reads no Mocha call in %s', command => {
    expect(read(command)).toBeNull()
  })

  it('gives a call the variables of the exports before it and of its own words', () => {
    expect(read('B=$A mocha', [['A=1']])).toStrictEqual({
      env: { A: '1', B: '1' },
      diagnostics: [],
      binary: 'mocha',
      nodeFlags: [],
      args: [],
    })
  })

  it('throws on ts-mocha, as a binary or by a path', () => {
    let message =
      "mootant does not run ts-mocha; set the mocha adapter's command option to mocha --require ts-node/register followed by the same arguments."

    expect(() => read('ts-mocha test')).toThrow(message)
    expect(() => read('node node_modules/.bin/ts-mocha')).toThrow(message)
  })
})
