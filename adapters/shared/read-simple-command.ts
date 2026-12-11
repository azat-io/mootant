import type { Diagnostic } from '../../types/mutant/diagnostic'

import { readCommandPrefix } from './read-command-prefix'
import { expandVariables } from './expand-variables'
import { listAssignments } from './list-assignments'

/**
 * Reads one simple command of a script up to its binary, past what comes before
 * it (`readCommandPrefix`): the variables the command sets, with those the
 * script exports before it, expanded as a shell does (`expandVariables`), the
 * name of the binary and the words after it. `npm exec` and `npm x` keep the
 * first `--` after the binary to themselves.
 *
 * @param words - Words of the simple command, with what they keep marked.
 * @param exported - `NAME=value` words of each `export` of the script before
 *   it.
 * @returns The variables with their values, the warnings about them, the base
 *   name of the binary and the words after it, still marked, or null when the
 *   words run a script of the package or hold no binary.
 */
export function readSimpleCommand(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): {
  env: Record<string, string>
  diagnostics: Diagnostic[]
  rest: string[]
  name: string
} | null {
  let all = [...exported.flat(), ...words]
  let prefix = readCommandPrefix(all)
  if (prefix === null) {
    return null
  }
  let before = all.slice(0, all.length - prefix.rest.length)
  let { diagnostics, env } = expandVariables(
    listAssignments(
      before,
      exported.flatMap((group, index) => group.map(() => index)),
    ),
  )
  let taken =
    before.includes('npm') && !before.includes('--') ?
      prefix.rest.indexOf('--')
    : -1
  return {
    rest: prefix.rest.filter((_, index) => index !== taken),
    name: prefix.name,
    diagnostics,
    env,
  }
}
