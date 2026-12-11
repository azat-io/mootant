import type { Diagnostic } from '../../types/mutant/diagnostic'

import { createWarning } from './create-warning'

/**
 * Start of Node's `--debug*` and `--inspect*` flags, which open a debugger.
 */
const DEBUG_FLAG = /^--(?:debug|inspect)/u

/**
 * Leaves Node's `--inspect*` and `--debug*` flags out of the Node flags of test
 * processes, with a warning each, since mootant runs many processes and a
 * debugger attaches to one.
 *
 * @param flags - Node flags in order, each with its value.
 * @param source - Where the flags come from, as the warnings name it.
 * @returns The flags that stay, each followed by its value, and the warnings.
 */
export function removeDebugFlags(
  flags: readonly (readonly string[])[],
  source = 'the test command',
): {
  diagnostics: Diagnostic[]
  flags: string[]
} {
  let diagnostics: Diagnostic[] = []
  let kept: string[] = []
  for (let flag of flags) {
    if (DEBUG_FLAG.test(flag[0]!)) {
      diagnostics.push(
        createWarning(`mootant ignores ${flag[0]} of ${source}.`),
      )
    } else {
      kept.push(...flag)
    }
  }
  return { flags: kept, diagnostics }
}
