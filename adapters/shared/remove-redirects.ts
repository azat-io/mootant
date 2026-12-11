/**
 * A word of a shell redirect, with its target after it or in the word; `>&` and
 * `<&` take a file descriptor as their target, as in `2>&1`.
 */
const REDIRECT = /^\d*(?:>>?|<)&?(?<target>\S*)$/u

/**
 * Removes the redirects of a command with their targets, which the shell takes
 * for itself and never hands to the binary.
 *
 * @param words - Words of the command, or of a part of it.
 * @returns The other words, in order.
 */
export function removeRedirects(words: readonly string[]): string[] {
  let rest: string[] = []
  for (let index = 0; index < words.length; index++) {
    let redirect = REDIRECT.exec(words[index]!)
    if (redirect === null) {
      rest.push(words[index]!)
    } else if (redirect.groups!['target'] === '') {
      index += 1
    }
  }
  return rest
}
