/**
 * A whitespace character, which ends a word outside quotes.
 */
const WHITESPACE = /\s/u

/**
 * Splits a shell command line into its simple commands and their words, as a
 * POSIX shell would before running them: commands end at `&&`, `||`, `;`, `|`,
 * `&` and line breaks, but for an `&` right after an unquoted `>` or `<`, which
 * belongs to a redirect such as `2>&1`; words end at unquoted whitespace;
 * single quotes keep their text as it is; a backslash escapes the next
 * character, inside double quotes only a double quote, a dollar sign, a
 * backtick or a backslash; quotes are removed. Nothing is expanded, so `$VAR`
 * and globs stay as written, for the tool the command runs to read; parentheses
 * and redirects are plain text.
 *
 * @param text - Command line, such as a `package.json` script.
 * @param mark - Text put before each `$` and backtick that the shell keeps as
 *   written, in single quotes, after a backslash or right before a quote, and
 *   before each `*`, `?` and `[` that quotes or a backslash keep, so that a
 *   caller that expands them can tell them apart; none by default.
 * @returns Words of each simple command that has any, in order.
 */
export function parseCommand(text: string, mark = ''): string[][] {
  let commands: string[][] = []
  let words: string[] = []
  let word: string | null = null
  let quote: null | '"' | "'" = null
  let redirect: number | null = null
  /**
   * Gives a character the shell keeps as written, marked when it would expand
   * otherwise.
   *
   * @param character - A character that quotes or a backslash keep.
   * @returns The character, with the mark before a `$`, a backtick, or a `*`,
   *   `?` or `[` that would match file names.
   */
  function keep(character: string): string {
    return '$`*?['.includes(character) ? mark + character : character
  }
  /**
   * Ends the current word, if any.
   */
  function endWord(): void {
    if (word !== null) {
      words.push(word)
      word = null
    }
  }
  /**
   * Ends the current command, if it has words.
   */
  function endCommand(): void {
    endWord()
    if (words.length > 0) {
      commands.push(words)
      words = []
    }
  }
  for (let index = 0; index < text.length; index++) {
    let character = text[index]!
    if (quote === "'") {
      if (character === "'") {
        quote = null
      } else {
        word += keep(character)
      }
    } else if (quote === '"') {
      if (character === '"') {
        quote = null
      } else if (character === '\\' && '"$\\`'.includes(text[index + 1]!)) {
        index += 1
        word += keep(text[index]!)
      } else if ('$`'.includes(character) && text[index + 1] !== '"') {
        word += character
      } else {
        word += keep(character)
      }
    } else if (character === '\\' && index + 1 < text.length) {
      index += 1
      if (text[index] !== '\n') {
        word = (word ?? '') + keep(text[index]!)
      }
    } else if (character === '"' || character === "'") {
      quote = character
      word ??= ''
    } else if (character === '&' && redirect === index - 1) {
      word += character
    } else if ('&|;\n'.includes(character)) {
      endCommand()
    } else if (WHITESPACE.test(character)) {
      endWord()
    } else {
      let quoted = text[index + 1] === '"' || text[index + 1] === "'"
      if ('<>'.includes(character)) {
        redirect = index
      }
      word =
        (word ?? '') +
        (quoted && '$`'.includes(character) ? mark + character : character)
    }
  }
  endCommand()
  return commands
}
