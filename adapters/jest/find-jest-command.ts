import type { JestCommand } from './types/jest-command'

import { splitNodeArguments } from '../shared/split-node-arguments'
import { findScriptCommand } from '../shared/find-script-command'
import { readSimpleCommand } from '../shared/read-simple-command'
import { removeShellWords } from '../shared/remove-shell-words'
import { removeDebugFlags } from '../shared/remove-debug-flags'
import { readTestScripts } from '../shared/read-test-scripts'
import { createWarning } from '../shared/create-warning'

/**
 * A path or binary name whose last part is Jest.
 */
const JEST_PATH = /(?:^|[/\\])jest(?:\.js)?$/u

/**
 * Finds the command a project runs Jest with: the given command, else the first
 * command of the test scripts of `package.json` (`readTestScripts`) that runs
 * Jest, else plain `jest`, with a warning when there is a test script, since
 * then none of them runs Jest in a way that can be read. `export NAME=value`
 * before the command counts as its own variable, and so does a variable set
 * alone under a name that an earlier `export` named or the environment holds
 * (`findScriptCommand`).
 *
 * @param root - Project root, with the `package.json` of the scripts.
 * @param command - Test command the options give, or undefined to read the
 *   scripts.
 * @returns Variables, Node flags and Jest's arguments of the command.
 * @throws {Error} When the given command does not run Jest.
 */
export async function findJestCommand(
  root: string,
  command: undefined | string,
): Promise<JestCommand> {
  let sources = command === undefined ? await readTestScripts(root) : [command]
  let resolved = findScriptCommand(sources, readJestCommand)
  if (resolved !== null) {
    return resolved
  }
  if (command !== undefined) {
    throw new Error(
      `The command "${command}" does not run Jest; give one such as "jest --config jest.config.js".`,
    )
  }
  return {
    diagnostics:
      sources.length > 0 ?
        [
          createWarning(
            'mootant cannot read how the test scripts run Jest, so it runs plain jest; give the command in the options of the adapter.',
          ),
        ]
      : [],
    nodeFlags: [],
    args: [],
    env: {},
  }
}

/**
 * Reads the test command of one simple command of a script: past what comes
 * before the binary (`readSimpleCommand`), the binary is Jest, or `node` with
 * flags and a path to Jest. Node's `--inspect*` and `--debug*` flags are left
 * out with a warning (`removeDebugFlags`).
 *
 * @param words - Words of the simple command.
 * @param exported - `NAME=value` words of each `export` of the script before
 *   it.
 * @returns The test command, or null when the words do not run Jest.
 */
function readJestCommand(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): JestCommand | null {
  let command = readSimpleCommand(words, exported)
  if (command === null) {
    return null
  }
  let { diagnostics, name, env } = command
  let removed = removeShellWords(command.rest)
  let { rest } = removed
  diagnostics.push(...removed.diagnostics)
  if (JEST_PATH.test(name)) {
    return { nodeFlags: [], diagnostics, args: rest, env }
  }
  if (name !== 'node') {
    return null
  }
  let { flags, files } = splitNodeArguments(rest)
  let [file = '', ...jestArguments] = files
  if (!JEST_PATH.test(file)) {
    return null
  }
  let kept = removeDebugFlags(flags)
  diagnostics.push(...kept.diagnostics)
  return { nodeFlags: kept.flags, args: jestArguments, diagnostics, env }
}
