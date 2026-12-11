import { describe, expect, it } from 'vitest'

import { removeShellWords } from '../../../adapters/shared/remove-shell-words'
import { KEPT } from '../../../adapters/shared/kept'

describe('removeShellWords', () => {
  it.each([
    [['--ci', '>', 'out.txt'], ['--ci']],
    [['--ci', '>>', 'out.txt'], ['--ci']],
    [['--ci', '>out.txt'], ['--ci']],
    [
      ['--ci', '2>', 'err.txt', '-i'],
      ['--ci', '-i'],
    ],
    [['--ci', '2>err.txt'], ['--ci']],
    [['--ci', '<', 'in.txt'], ['--ci']],
    [['--ci', '2>&1'], ['--ci']],
    [
      ['--ci', '>&2', '<&3', '-i'],
      ['--ci', '-i'],
    ],
    [
      ['--ci', '2>&', '1', '-i'],
      ['--ci', '-i'],
    ],
    [['--ci', '>'], ['--ci']],
  ])('leaves the redirects of %j out with their targets', (words, rest) => {
    expect(removeShellWords(words)).toStrictEqual({ diagnostics: [], rest })
  })

  it('keeps a word that holds a redirect character among other text', () => {
    expect(
      removeShellWords(['-t', '<Button />', '--config=a>b.js']),
    ).toStrictEqual({
      rest: ['-t', '<Button />', '--config=a>b.js'],
      diagnostics: [],
    })
  })

  it('leaves out a word that is only a shell variable, with a warning', () => {
    let words = ['$JEST_ARGS', '--ci', `\${ARGS}`, '$@', '$*', '$1']

    expect(removeShellWords(words)).toStrictEqual({
      diagnostics: ['$JEST_ARGS', `\${ARGS}`, '$@', '$*', '$1'].map(word => ({
        message: `mootant ignores ${word} of the test command.`,
        code: 'config-overridden',
        severity: 'warning',
        column: null,
        line: null,
        file: null,
      })),
      rest: ['--ci'],
    })
  })

  it('keeps a variable inside a word, and a $ the shell keeps as written without its mark', () => {
    expect(
      removeShellWords(['--config=$CONFIG', 'src/$NAME', `${KEPT}$ARGS`]),
    ).toStrictEqual({
      rest: ['--config=$CONFIG', 'src/$NAME', '$ARGS'],
      diagnostics: [],
    })
  })
})
