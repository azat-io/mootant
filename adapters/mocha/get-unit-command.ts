import path from 'node:path'

import type { Diagnostic } from '../../types/mutant/diagnostic'

import { filterMochaArguments } from './filter-mocha-arguments'
import { placeTestPreload } from '../shared/place-test-preload'
import { removeDebugFlags } from '../shared/remove-debug-flags'
import { readNodeOptions } from '../shared/read-node-options'
import { allowsSpares } from '../shared/allows-spares'

/**
 * Builds what Mocha's test processes run after the Node binary, with their
 * variables: mootant's preload placed before the modules the project loads
 * first (`placeTestPreload`), the command's own Node flags that they keep, then
 * the Node flags that Mocha's options move onto Node's command line, as the
 * inspect found them, without `--inspect*` and `--debug*`, which get a warning
 * each that names the Mocha options, as a debugger attaches to one process of
 * many (`removeDebugFlags`). Then come Mocha's command line by its real path,
 * which ignores Node flags among its arguments, and Mocha's arguments, as the
 * command has them or as `bin/mocha.js` hands them to the child it spawns, with
 * mootant's flags (`filterMochaArguments`), which turn Mocha's timeouts off
 * where the inspect found that `bin/mocha.js` does.
 *
 * @param input - The command's Node flags, what the inspect found, and
 *   mootant's files.
 * @param input.args - Mocha's arguments: the command's, or those of the child
 *   that `bin/mocha.js` spawns, as the inspect found them.
 * @param input.nodeFlags - The command's own Node flags, or none when
 *   `bin/mocha.js` spawns a child, as that child gets none.
 * @param input.env - Environment variables of the test processes.
 * @param input.node - Node flags that Mocha's options move onto Node's command
 *   line, as the inspect found them.
 * @param input.timeouts - Whether Mocha's timeouts stay on, as the inspect
 *   found.
 * @param input.directory - Work directory of the session.
 * @param input.reporter - Absolute path of mootant's reporter module.
 * @param input.preload - Absolute path of mootant's preload.
 * @param input.mocha - Real absolute path of Mocha's directory.
 * @returns Arguments and variables of the test processes, the warnings, and
 *   whether a test process may start before its unit, as a spare: no legacy
 *   loader runs before the preload, and no flag keeps an idle process busy
 *   (`allowsSpares`).
 */
export function getUnitCommand(input: {
  nodeFlags: readonly string[]
  args: readonly string[]
  node: readonly string[]
  env: NodeJS.ProcessEnv
  directory: string
  timeouts: boolean
  reporter: string
  preload: string
  mocha: string
}): {
  diagnostics: Diagnostic[]
  env: NodeJS.ProcessEnv
  allowsSpares: boolean
  args: string[]
} {
  let { env } = input
  let kept = removeDebugFlags(
    input.node.map(flag => [flag]),
    'the Mocha options',
  )
  let flags = [...input.nodeFlags, ...kept.flags]
  let placed = placeTestPreload({
    directory: input.directory,
    preload: input.preload,
    flags,
    env,
  })
  return {
    args: [
      ...placed.args,
      path.join(input.mocha, 'lib', 'cli', 'cli.js'),
      ...filterMochaArguments(input.args, {
        timeouts: input.timeouts,
        reporter: input.reporter,
      }),
    ],
    allowsSpares:
      placed.legacy.length === 0 &&
      allowsSpares([...readNodeOptions(env['NODE_OPTIONS'] ?? ''), ...flags]),
    diagnostics: kept.diagnostics,
    env: placed.env,
  }
}
