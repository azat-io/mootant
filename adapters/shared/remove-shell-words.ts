import type { Diagnostic } from '../../types/mutant/diagnostic'

import { removeRedirects } from './remove-redirects'
import { createWarning } from './create-warning'
import { KEPT } from './kept'

/**
 * A word that is only a shell variable, whose words mootant cannot know.
 */
const SHELL_VARIABLE = /^\$(?:\w+|\{\w+\}|[*@])$/u

/**
 * Removes the words a shell would not hand to the binary: redirects with their
 * targets (`removeRedirects`), and, with a warning, words that are only a
 * variable. What a word keeps as written stays.
 *
 * @param words - Words after the binary, with what they keep marked.
 * @returns The words that stay, without marks, and the warnings.
 */
export function removeShellWords(words: readonly string[]): {
  diagnostics: Diagnostic[]
  rest: string[]
} {
  let diagnostics: Diagnostic[] = []
  let rest: string[] = []
  for (let word of removeRedirects(words)) {
    if (SHELL_VARIABLE.test(word)) {
      diagnostics.push(
        createWarning(`mootant ignores ${word} of the test command.`),
      )
    } else {
      rest.push(word.replaceAll(KEPT, ''))
    }
  }
  return { diagnostics, rest }
}
