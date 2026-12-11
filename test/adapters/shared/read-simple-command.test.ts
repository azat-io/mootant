import { afterEach, describe, expect, it, vi } from 'vitest'

import { readSimpleCommand } from '../../../adapters/shared/read-simple-command'
import { KEPT } from '../../../adapters/shared/kept'

describe('readSimpleCommand', () => {
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('reads the variables with those exported before, the binary and the words after it, still marked', () => {
    vi.stubEnv('FROM_SHELL', 'shell')

    expect(
      readSimpleCommand(
        ['B=$A', 'npx', '--yes', 'node_modules/.bin/mocha', `${KEPT}$X`, 'a'],
        [['A=1', 'C=$FROM_SHELL']],
      ),
    ).toStrictEqual({
      env: { C: 'shell', A: '1', B: '1' },
      rest: [`${KEPT}$X`, 'a'],
      diagnostics: [],
      name: 'mocha',
    })
  })

  it('warns about a variable whose value it cannot expand', () => {
    expect(readSimpleCommand(['A=$(pwd)', 'mocha'], [])).toStrictEqual({
      diagnostics: [
        {
          message:
            'mootant cannot expand the value of A in the test command, so it keeps it as written; give A in the env option of the adapter.',
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        },
      ],
      env: { A: '$(pwd)' },
      name: 'mocha',
      rest: [],
    })
  })

  it.each([
    [
      ['npm', 'exec', 'mocha', '--', '-b', '--', 'a'],
      ['-b', '--', 'a'],
    ],
    [['npm', 'x', 'mocha', '--', '-b'], ['-b']],
    [
      ['npm', 'exec', '--', 'mocha', '--', '-b'],
      ['--', '-b'],
    ],
    [
      ['npx', 'mocha', '--', '-b'],
      ['--', '-b'],
    ],
  ])('leaves npm exec the first -- after the binary in %j', (words, rest) => {
    expect(readSimpleCommand(words, [])?.rest).toStrictEqual(rest)
  })

  it.each([[['npm', 'run', 'test']], [['A=1']], [['env']]])(
    'gives null for %j, which runs a script or holds no binary',
    words => {
      expect(readSimpleCommand(words, [])).toBeNull()
    },
  )
})
