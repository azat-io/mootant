import type { NodeTestCommand } from './types/node-test-command'

import { findScriptCommand } from '../shared/find-script-command'
import { readTestScripts } from '../shared/read-test-scripts'
import { createWarning } from '../shared/create-warning'
import { resolveCommand } from './resolve-command'

/**
 * Finds the command a project runs node:test with: the given command, else the
 * first command of the test scripts of `package.json` (`readTestScripts`) that
 * runs node:test (`resolveCommand`), with the variables the script exports
 * before it (`findScriptCommand`), else plain `node --test`, with a warning
 * when there is a test script, since then none of them runs node:test in a way
 * that can be read.
 *
 * @param root - Project root, with the `package.json` of the scripts.
 * @param command - Test command the options give, or undefined to read the
 *   scripts.
 * @returns Tool, flags, files, variables and warnings of the command.
 * @throws {Error} When the given command does not run node:test.
 */
export async function findTestCommand(
  root: string,
  command: undefined | string,
): Promise<NodeTestCommand> {
  let sources = command === undefined ? await readTestScripts(root) : [command]
  let resolved = findScriptCommand(sources, resolveCommand)
  if (resolved !== null) {
    return resolved
  }
  if (command !== undefined) {
    throw new Error(
      `The command "${command}" does not run node:test; give one such as "node --test", "tsx --test", "bnt" or "borp".`,
    )
  }
  return {
    diagnostics:
      sources.length > 0 ?
        [
          createWarning(
            "mootant cannot read how the test scripts run node:test, so it runs plain node --test; set the node-test adapter's command option to the node:test command.",
          ),
        ]
      : [],
    flags: [['--test']],
    tool: 'node',
    files: [],
    env: {},
  }
}
