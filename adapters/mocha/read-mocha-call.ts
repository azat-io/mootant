import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { MochaCommand } from './types/mocha-command'

import { splitNodeArguments } from '../shared/split-node-arguments'
import { readSimpleCommand } from '../shared/read-simple-command'
import { readCommandPrefix } from '../shared/read-command-prefix'
import { removeDebugFlags } from '../shared/remove-debug-flags'
import { createWarning } from '../shared/create-warning'
import { findWrapped } from '../shared/find-wrapped'
import { WRAPPERS } from '../shared/wrappers'
import { KEPT } from '../shared/kept'

/**
 * A binary name or a path whose last part is Mocha's: `mocha`, `_mocha` or
 * `mocha.js`.
 */
const MOCHA_PATH = /(?:^|[/\\])(?<binary>_mocha|mocha(?:\.js)?)$/u

/**
 * A binary name or a path whose last part is ts-mocha.
 */
const TS_MOCHA_PATH = /(?:^|[/\\])ts-mocha$/u

/**
 * Reads one simple command of a script as a Mocha call, as both the start
 * (`findMochaCommand`) and the detection (`scoreMocha`) read it: past what
 * comes before the binary (`readSimpleCommand`), the binary is Mocha, or `node`
 * with flags and a path to Mocha. `node` with `--test` among its flags runs
 * node:test, whatever its files are called, so it is never a Mocha call. A
 * binary of nyc, c8 or istanbul gives way, with its own options and their
 * values, to the command it runs (`findWrapped`), and istanbul keeps the first
 * `--` after Mocha to itself. Node's `--inspect*` and `--debug*` flags are left
 * out with a warning (`removeDebugFlags`).
 *
 * @param words - Words of the simple command, with what they keep marked.
 * @param exported - `NAME=value` words of each `export` before it.
 * @returns The Mocha call with Mocha's words still marked, or null when the
 *   words run something else.
 * @throws {Error} When the words run ts-mocha, as a binary or by a path.
 */
export function readMochaCall(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): MochaCommand | null {
  let prefix = readCommandPrefix(words)
  if (prefix === null) {
    return null
  }
  let diagnostics: Diagnostic[] = []
  let tool = WRAPPERS.has(prefix.name) ? prefix.name : null
  let read = words
  if (tool !== null) {
    let start = findWrapped(tool, prefix.rest, [
      'mocha.js',
      'ts-mocha',
      '_mocha',
      'mocha',
      'node',
    ])
    if (start === -1) {
      return null
    }
    read = [
      ...words.slice(0, words.length - prefix.rest.length - 1),
      ...prefix.rest.slice(start),
    ]
    diagnostics.push(
      createWarning(
        `mootant runs Mocha without the ${tool} of the test command, so it collects no coverage${tool === 'nyc' ? ' and loads none of its --require modules' : ''}.`,
      ),
    )
  }
  let {
    diagnostics: expanded,
    name,
    rest,
    env,
  } = readSimpleCommand(read, exported)!
  let { flags, files } =
    name === 'node' ?
      splitNodeArguments(rest)
    : { files: [name, ...rest], flags: [] }
  if (flags.some(([flag]) => flag === '--test')) {
    return null
  }
  let [script = '', ...after] = files
  let file = script.replaceAll(KEPT, '')
  if (TS_MOCHA_PATH.test(file)) {
    throw new Error(
      "mootant does not run ts-mocha; set the mocha adapter's command option to mocha --require ts-node/register followed by the same arguments.",
    )
  }
  let binary = MOCHA_PATH.exec(file)?.groups!['binary']
  if (binary === undefined) {
    return null
  }
  let end = tool === 'istanbul' ? after.indexOf('--') : -1
  let kept = removeDebugFlags(
    flags.map(flag => flag.map(word => word.replaceAll(KEPT, ''))),
  )
  return {
    diagnostics: [...expanded, ...diagnostics, ...kept.diagnostics],
    args: after.filter((_, index) => index !== end),
    nodeFlags: kept.flags,
    binary,
    env,
  }
}
