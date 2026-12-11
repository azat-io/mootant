/* Cspell:words nycrc */

import { readCommandPrefix } from './read-command-prefix'

/**
 * Options that take the next word as their value, unless `=` joins them, by
 * tool: nyc's options of `@istanbuljs/schema` that are not booleans, with those
 * nyc hides from yargs, which gives them a value as it gives any option it does
 * not know, and c8's options of `lib/parse-args.js` that are not booleans.
 * There is no table of istanbul's.
 */
const VALUE_OPTIONS: Record<string, Set<string>> = {
  nyc: new Set([
    '--coverage-global-scope-func',
    '--coverage-global-scope',
    '--ignore-class-methods',
    '--coverage-variable',
    '--parser-plugins',
    '--temp-directory',
    '--nycrc-path',
    '--statements',
    '--report-dir',
    '--extension',
    '--functions',
    '--cache-dir',
    '--branches',
    '--reporter',
    '--temp-dir',
    '--exclude',
    '--include',
    '--require',
    '--lines',
    '--cwd',
    '-e',
    '-i',
    '-n',
    '-r',
    '-t',
    '-x',
  ]),
  c8: new Set([
    '--wrapper-length',
    '--temp-directory',
    '--reports-dir',
    '--statements',
    '--report-dir',
    '--extension',
    '--functions',
    '--branches',
    '--reporter',
    '--exclude',
    '--include',
    '--resolve',
    '--config',
    '--lines',
    '--src',
    '-c',
    '-e',
    '-n',
    '-o',
    '-r',
    '-x',
  ]),
}

/**
 * Finds where the command that a coverage tool (`WRAPPERS`) runs starts, past
 * the tool's own options: never at a word that starts with `-`, nor at the word
 * after an option of the tool that takes it as its value (`VALUE_OPTIONS`), but
 * at the first other word from which the words run one of the given binaries
 * (`readCommandPrefix`).
 *
 * @param tool - Name of the coverage tool.
 * @param words - Words after the tool's binary.
 * @param names - Base names of the binaries whose commands the caller reads.
 * @returns Place of that word among them, or -1 when the tool runs a script of
 *   the package, or none of those.
 */
export function findWrapped(
  tool: string,
  words: readonly string[],
  names: readonly string[],
): number {
  for (let index = 0; index < words.length; index++) {
    if (VALUE_OPTIONS[tool]?.has(words[index]!)) {
      index += 1
    } else if (!words[index]!.startsWith('-')) {
      let prefix = readCommandPrefix(words.slice(index))
      if (prefix === null) {
        return -1
      }
      if (names.includes(prefix.name)) {
        return index
      }
    }
  }
  return -1
}
