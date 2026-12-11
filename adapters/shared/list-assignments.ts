import type { Assignment } from './types/assignment'

/**
 * A word that sets a variable.
 */
const ASSIGNMENT = /^(?<name>[A-Z_a-z]\w*)=(?<value>.*)$/su

/**
 * Lists the variables the words before the binary set, in order, each with the
 * part of the script that sets it: an `export` before the command, a word
 * before the command name, or a word after `env` or `cross-env`.
 *
 * @param before - Words before the binary, the exported ones first.
 * @param exports - Number of the `export` of each exported word among them, in
 *   order.
 * @returns The variables as written.
 */
export function listAssignments(
  before: readonly string[],
  exports: readonly number[],
): Assignment[] {
  let exported = exports.length
  let command = before.findIndex(
    (word, index) => index >= exported && !ASSIGNMENT.test(word),
  )
  let crossEnvironment = before.indexOf('cross-env')

  /**
   * Tells which part of the script a word that sets a variable belongs to.
   *
   * @param index - Place of the word among the words before the binary.
   * @returns Where the variable comes from.
   */
  function findPlace(index: number): Assignment['place'] {
    if (index < exported) {
      return 'exported'
    }
    if (command === -1 || index < command) {
      return 'temporary'
    }
    return crossEnvironment !== -1 && index > crossEnvironment ?
        'cross-env'
      : 'given'
  }

  return before.flatMap((word, index) => {
    let assignment = ASSIGNMENT.exec(word)
    if (assignment === null) {
      return []
    }
    let { value, name } = assignment.groups as { value: string; name: string }
    return [
      {
        command: exports[index] ?? (exports.at(-1) ?? -1) + 1,
        place: findPlace(index),
        written: value,
        name,
      },
    ]
  })
}
