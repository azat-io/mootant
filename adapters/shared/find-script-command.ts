import { parseCommand } from './parse-command'
import { ASSIGNMENT } from './assignment'
import { KEPT } from './kept'

/**
 * Finds the first simple command of the command lines, in order, that `read`
 * takes. An `export` is no command of its own: it hands each command after it
 * in its line its `NAME=value` words. Nor is a command made only of
 * `NAME=value` words: as the shell does, it hands each word on as an `export`
 * of its own when an `export` before it in its line named the name, with or
 * without a value, or the environment of mootant holds it, and keeps any other
 * to the shell. Words carry `KEPT` before each character the shell keeps as
 * written that it would expand otherwise.
 *
 * @param sources - Command lines, such as the test scripts of `package.json`.
 * @param read - Reads one simple command from its words and the `NAME=value`
 *   words of each `export` before it in its line, or gives null when it does
 *   not take the command.
 * @returns What `read` gave for the first command it took, or null when it took
 *   none.
 */
export function findScriptCommand<Command>(
  sources: readonly string[],
  read: (
    words: readonly string[],
    exported: readonly (readonly string[])[],
  ) => Command | null,
): Command | null {
  for (let source of sources) {
    let exported: string[][] = []
    let names = new Set<string>()
    for (let words of parseCommand(source, KEPT)) {
      if (words[0] === 'export') {
        exported.push(words.slice(1).filter(word => word.includes('=')))
        for (let word of words.slice(1)) {
          names.add(word.split('=', 1)[0]!)
        }
      } else if (words.every(word => ASSIGNMENT.test(word))) {
        for (let word of words) {
          let name = word.split('=', 1)[0]!
          if (names.has(name) || Object.hasOwn(process.env, name)) {
            exported.push([word])
          }
        }
      } else {
        let resolved = read(words, exported)
        if (resolved !== null) {
          return resolved
        }
      }
    }
  }
  return null
}
