import type { NodeTestCommand } from './types/node-test-command'

import { splitNodeArguments } from '../shared/split-node-arguments'
import { readSimpleCommand } from '../shared/read-simple-command'
import { readCommandPrefix } from '../shared/read-command-prefix'
import { findWrapped } from '../shared/find-wrapped'
import { WRAPPERS } from '../shared/wrappers'
import { KEPT } from '../shared/kept'

/**
 * Options of better-node-test that take a value: `-t` becomes a name pattern,
 * the coverage ones are left out.
 */
const BNT_VALUES = new Set([
  '--coverage-include',
  '--coverage-exclude',
  '--coverage',
  '-t',
])

/**
 * Options of borp that take a value and change nothing mootant runs.
 */
const BORP_VALUES = new Set([
  '--coverage-exclude',
  '--post-compile',
  '--concurrency',
  '--reporter',
  '--ignore',
  '-X',
  '-P',
  '-c',
  '-r',
  '-i',
])

/**
 * Reads the test command of one simple command of a script (`parseCommand`):
 * past what comes before the binary (`readSimpleCommand`), with the variables
 * that the script exports before it, the binary is `node` with `--test`, `tsx`
 * with `--test` (Node with `--import tsx`; its `--tsconfig` becomes
 * `TSX_TSCONFIG_PATH`), better-node-test (`bnt`: `NODE_ENV=test`, `-t` as a
 * name pattern, coverage options left out) or borp (`--pattern`, `--timeout`,
 * `--only` and `--expose-gc` kept, its other options left out). A binary of a
 * coverage tool such as nyc or c8 gives way, with its own options and their
 * values, to the command it runs (`findWrapped`), without a warning. The words
 * after the binary lose their `KEPT` marks. A command that runs a script of the
 * package, or anything else, gives null.
 *
 * @param words - Words of the simple command, with what they keep marked.
 * @param exported - `NAME=value` words of each `export` of the script before
 *   it.
 * @returns The test command, or null when the words do not run node:test.
 */
export function resolveCommand(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): NodeTestCommand | null {
  let prefix = readCommandPrefix(words)
  if (prefix === null) {
    return null
  }
  let read = words
  if (WRAPPERS.has(prefix.name)) {
    let start = findWrapped(prefix.name, prefix.rest, [
      'better-node-test',
      'borp',
      'node',
      'bnt',
      'tsx',
    ])
    if (start === -1) {
      return null
    }
    read = [
      ...words.slice(0, words.length - prefix.rest.length - 1),
      ...prefix.rest.slice(start),
    ]
  }
  let { diagnostics, name, rest, env } = readSimpleCommand(read, exported)!
  let after = rest.map(word => word.replaceAll(KEPT, ''))
  let command: Omit<NodeTestCommand, 'diagnostics'> | null = null
  switch (name) {
    case 'better-node-test':
    case 'bnt': {
      command = readBnt(after, env)
      break
    }
    case 'node':
    case 'tsx': {
      command = readNode(name, after, env)
      break
    }
    case 'borp': {
      command = readBorp(after, env)
      break
    }
  }
  return command === null ? null : { ...command, diagnostics }
}

/**
 * Reads the words after borp.
 *
 * @param words - Words after the binary.
 * @param environment - Variables the command sets.
 * @returns The command, without its warnings.
 */
function readBorp(
  words: string[],
  environment: Record<string, string>,
): Omit<NodeTestCommand, 'diagnostics'> {
  let flags: string[][] = []
  let files: string[] = []
  for (let index = 0; index < words.length; index++) {
    let word = words[index]!
    switch (word) {
      case '--expose-gc': {
        flags.push(['--expose-gc'])
        break
      }
      case '--pattern':
      case '-p': {
        index += 1
        files.push(words[index] ?? '')
        break
      }
      case '--timeout':
      case '-t': {
        index += 1
        flags.push(['--test-timeout', words[index] ?? ''])
        break
      }
      case '--only':
      case '-o': {
        flags.push(['--test-only'])
        break
      }
      default:
        if (BORP_VALUES.has(word)) {
          index += 1
        } else if (!word.startsWith('-')) {
          files.push(word)
        }
    }
  }
  return { env: environment, tool: 'borp', flags, files }
}

/**
 * Reads the words after `node` or `tsx`, which run node:test only with
 * `--test`.
 *
 * @param tool - `node` or `tsx`.
 * @param words - Words after the binary.
 * @param environment - Variables the command sets, filled here.
 * @returns The command, without its warnings, or null without `--test`.
 */
function readNode(
  tool: 'node' | 'tsx',
  words: string[],
  environment: Record<string, string>,
): Omit<NodeTestCommand, 'diagnostics'> | null {
  let rest = words
  if (tool === 'tsx') {
    rest = []
    for (let index = 0; index < words.length; index++) {
      if (words[index] === '--tsconfig') {
        index += 1
        environment['TSX_TSCONFIG_PATH'] = words[index] ?? ''
      } else if (words[index]!.startsWith('--tsconfig=')) {
        environment['TSX_TSCONFIG_PATH'] = words[index]!.slice(11)
      } else {
        rest.push(words[index]!)
      }
    }
  }
  let { flags, files } = splitNodeArguments(rest)
  if (flags.every(([flag]) => flag !== '--test')) {
    return null
  }
  return {
    flags: tool === 'tsx' ? [['--import', 'tsx'], ...flags] : flags,
    env: environment,
    files,
    tool,
  }
}

/**
 * Reads the words after better-node-test.
 *
 * @param words - Words after the binary.
 * @param environment - Variables the command sets.
 * @returns The command, without its warnings, or null for its help.
 */
function readBnt(
  words: string[],
  environment: Record<string, string>,
): Omit<NodeTestCommand, 'diagnostics'> | null {
  let flags: string[][] = []
  let files: string[] = []
  for (let index = 0; index < words.length; index++) {
    let word = words[index]!
    if (word === '--help' || word === '-h') {
      return null
    }
    if (BNT_VALUES.has(word)) {
      index += 1
      if (word === '-t') {
        flags.push([`--test-name-pattern=${words[index] ?? ''}`])
      }
    } else if (word !== '--debug') {
      files.push(word)
    }
  }
  return {
    env: { ...environment, NODE_ENV: 'test' },
    tool: 'bnt',
    flags,
    files,
  }
}
