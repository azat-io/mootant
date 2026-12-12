import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { Assignment } from './types/assignment'

import { createWarning } from './create-warning'
import { KEPT } from './kept'

/**
 * What a shell expands in the value of a variable, unless `KEPT` comes before
 * it: a variable, which mootant expands, or another form, which it cannot, such
 * as `${NAME:-word}`, `$(command)`, a backtick, `$1` or `$$`.
 */
const EXPANSION =
  /(?<!\0)\$(?:\{(?<braced>[A-Z_a-z]\w*)\}|(?<plain>[A-Z_a-z]\w*)|[\d!#$(*\-?@{])|(?<!\0)`/gu

/**
 * A variable in a value `cross-env` sets, with the backslashes before it, as
 * `cross-env` reads it once the shell is done: an odd number of them keeps the
 * variable as written.
 */
const CROSS_ENV_REFERENCE =
  /(?<escapes>\\*)(?<written>\$(?<plain>\w+)|\$\{(?<braced>\w+)\})/gu

/**
 * Expands `$NAME` and `${NAME}` in the variables a command sets, as a shell
 * does, from the environment of mootant and what the script exported before the
 * command; the variables set before the command name also take the ones before
 * them, while the shell expands the words of `env` and `cross-env` before any
 * of those takes effect, and those of one `export` before it sets any. An unset
 * name gives nothing, and a `$` the shell keeps as written stays. A value with
 * an expansion mootant cannot make keeps it as written, with a warning that
 * names the variable alone, as its value may be a secret. What the shell gives
 * `cross-env` it expands once more, as it does itself: a variable after an odd
 * number of backslashes stays as written, without them, and the others take the
 * variables of its own process, those set for it and the environment of
 * mootant, not those it sets.
 *
 * @param assignments - The variables in the order the command sets them, with
 *   quotes removed and what they keep marked.
 * @returns The variables with their values, and the warnings.
 */
export function expandVariables(assignments: readonly Assignment[]): {
  env: Record<string, string>
  diagnostics: Diagnostic[]
} {
  let diagnostics: Diagnostic[] = []
  let environment: Record<string, string> = {}
  let exported: Record<string, string> = {}
  let temporary: Record<string, string> = {}
  let given: Record<string, string> = {}
  let earlier: Record<string, string> = {}
  let current = -1
  for (let { written, command, place, name } of assignments) {
    if (command !== current) {
      earlier = { ...exported }
      current = command
    }
    let unread: string[] = []
    let known = exported
    if (place === 'exported') {
      known = earlier
    } else if (place === 'temporary') {
      known = { ...exported, ...temporary }
    }
    let value = written
      .replaceAll(
        EXPANSION,
        (
          expansion: string,
          braced: undefined | string,
          plain: undefined | string,
        ) => {
          let reference = braced ?? plain
          if (reference === undefined) {
            unread.push(expansion)
            return expansion
          }
          return lookUp(known, reference) ?? ''
        },
      )
      .replaceAll(KEPT, '')
    if (unread.length > 0) {
      diagnostics.push(
        createWarning(
          `mootant cannot expand the value of ${name} in the test command, so it keeps it as written; give ${name} in the env option of the adapter.`,
        ),
      )
    }
    if (place === 'cross-env') {
      let own = { ...exported, ...given }
      value = value.replaceAll(
        CROSS_ENV_REFERENCE,
        (...parameters: unknown[]) => {
          let {
            written: reference,
            plain: variable,
            escapes,
            braced,
          } = parameters.at(-1) as {
            braced: undefined | string
            plain: undefined | string
            escapes: string
            written: string
          }
          variable ??= braced!
          return escapes.length % 2 === 1 ?
              reference
            : escapes.slice(0, escapes.length / 2) +
                (lookUp(own, variable) ?? '')
        },
      )
    } else if (place === 'exported') {
      exported[name] = value
    } else {
      given[name] = value
      if (place === 'temporary') {
        temporary[name] = value
      }
    }
    environment[name] = value
  }
  return { env: environment, diagnostics }
}

/**
 * Finds the value of a variable among those a command set so far, else in the
 * environment of mootant, where a name it only inherits, such as `constructor`,
 * is unset, as in the shell.
 *
 * @param known - Variables the command set that count here.
 * @param name - Name of the variable.
 * @returns Its value, or undefined when it is unset.
 */
function lookUp(
  known: Record<string, string>,
  name: string,
): undefined | string {
  if (Object.hasOwn(known, name)) {
    return known[name]
  }
  return Object.hasOwn(process.env, name) ? process.env[name] : undefined
}
