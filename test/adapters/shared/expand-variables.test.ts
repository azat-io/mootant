import { afterEach, describe, expect, it, vi } from 'vitest'

import type { Assignment } from '../../../adapters/shared/types/assignment'

import { expandVariables } from '../../../adapters/shared/expand-variables'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Lists variables set in one place of a script, in order.
 *
 * @param place - Where the script sets them.
 * @param command - Number of their `export`, or of the command after the last
 *   one.
 * @param words - Words that set them, `NAME=value` with the value as written.
 * @returns The variables.
 */
function set(
  place: Assignment['place'],
  command: number,
  words: string[],
): Assignment[] {
  return words.map(word => {
    let index = word.indexOf('=')
    return {
      written: word.slice(index + 1),
      name: word.slice(0, index),
      command,
      place,
    }
  })
}

describe('expandVariables', () => {
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('expands the variables before the command name from the environment, the exports and those before them', () => {
    vi.stubEnv('FROM_SHELL', 'shell')
    vi.stubEnv('REDEFINED', 'before')
    vi.stubEnv('NOT_SET', undefined)

    expect(
      expandVariables([
        ...set('exported', 0, ['SHARED=shared']),
        ...set('temporary', 1, [
          'NODE_OPTIONS=$FROM_SHELL --flag',
          `BRACED=\${FROM_SHELL}/x`,
          'REDEFINED=$REDEFINED-after',
          'EARLIER=$BRACED!',
          'FROM_EXPORT=$SHARED',
          'UNSET=[$NOT_SET]',
          'PRICE=5$',
        ]),
      ]),
    ).toStrictEqual({
      env: {
        NODE_OPTIONS: 'shell --flag',
        REDEFINED: 'before-after',
        FROM_EXPORT: 'shared',
        EARLIER: 'shell/x!',
        BRACED: 'shell/x',
        SHARED: 'shared',
        UNSET: '[]',
        PRICE: '5$',
      },
      diagnostics: [],
    })
  })

  it('expands a name that the environment only inherits, such as constructor, as unset, as the shell does', () => {
    expect(
      expandVariables(
        set('temporary', 0, [
          'PROTO=[$__proto__]',
          'TYPE=[$constructor]',
          `TEXT=[\${toString}]`,
        ]),
      ),
    ).toStrictEqual({
      env: { PROTO: '[]', TEXT: '[]', TYPE: '[]' },
      diagnostics: [],
    })
  })

  it('keeps a $ or a backtick the shell keeps as written, without its mark', () => {
    vi.stubEnv('FROM_SHELL', 'shell')

    expect(
      expandVariables(
        set('temporary', 0, [
          `SINGLE=${KEPT}$FROM_SHELL`,
          `BEFORE=x${KEPT}$FROM_SHELL`,
          `PASSWORD=pa${KEPT}$${KEPT}$word`,
          `TICKS=a${KEPT}\`b${KEPT}\``,
          'DOUBLE=$FROM_SHELL',
        ]),
      ),
    ).toStrictEqual({
      env: {
        BEFORE: 'x$FROM_SHELL',
        SINGLE: '$FROM_SHELL',
        PASSWORD: 'pa$$word',
        DOUBLE: 'shell',
        TICKS: 'a`b`',
      },
      diagnostics: [],
    })
  })

  it('keeps an expansion it cannot make as written, with one warning per variable that names the variable alone', () => {
    expect(
      expandVariables(
        set('temporary', 0, [
          `DEFAULT=\${FROM_SHELL:-x}`,
          'OUTPUT=$(pwd)',
          'TICKS=`pwd`',
          'FIRST=$1',
          'PID=pa$$word',
          'MIXED=$(pwd)$1',
        ]),
      ),
    ).toStrictEqual({
      diagnostics: ['DEFAULT', 'OUTPUT', 'TICKS', 'FIRST', 'PID', 'MIXED'].map(
        name => ({
          message: `mootant cannot expand the value of ${name} in the test command, so it keeps it as written; give ${name} in the env option of the adapter.`,
          code: 'config-overridden',
          severity: 'warning',
          column: null,
          line: null,
          file: null,
        }),
      ),
      env: {
        DEFAULT: `\${FROM_SHELL:-x}`,
        MIXED: '$(pwd)$1',
        OUTPUT: '$(pwd)',
        PID: 'pa$$word',
        TICKS: '`pwd`',
        FIRST: '$1',
      },
    })
  })

  it('expands the words of one export before it sets any, and those of a later export after', () => {
    vi.stubEnv('A', 'old')

    expect(
      expandVariables([
        ...set('exported', 0, ['A=1', 'B=$A']),
        ...set('exported', 1, ['C=$A']),
      ]),
    ).toStrictEqual({ env: { B: 'old', A: '1', C: '1' }, diagnostics: [] })
  })

  it('expands the words of env and cross-env with what the shell has, before the variables ahead of the command take effect', () => {
    vi.stubEnv('FLAG', 'old')

    expect(
      expandVariables([
        ...set('temporary', 0, ['FLAG=one']),
        ...set('given', 0, ['GIVEN=$FLAG']),
        ...set('cross-env', 0, ['TARGET=$FLAG', `SEEN=${KEPT}$FLAG`]),
      ]),
    ).toStrictEqual({
      env: { TARGET: 'old', GIVEN: 'old', FLAG: 'one', SEEN: 'one' },
      diagnostics: [],
    })
  })

  it('expands what cross-env sets once more, as cross-env does: with its own escapes and the variables of its own process alone', () => {
    vi.stubEnv('FROM_SHELL', 'shell')
    vi.stubEnv('OWN', undefined)

    expect(
      expandVariables([
        ...set('temporary', 0, [`KEPT=${KEPT}$FROM_SHELL`, 'OUTER=outer']),
        ...set('cross-env', 0, [
          `SET=${KEPT}$FROM_SHELL`,
          `ESCAPED=\\${KEPT}$FROM_SHELL`,
          `HALVED=\\\\${KEPT}$FROM_SHELL`,
          `BRACED=${KEPT}\${FROM_SHELL}`,
          `FROM_OUTER=${KEPT}$OUTER`,
          'OWN=own',
          `FROM_OWN=${KEPT}$OWN`,
        ]),
      ]),
    ).toStrictEqual({
      env: {
        HALVED: String.raw`\shell`,
        ESCAPED: '$FROM_SHELL',
        KEPT: '$FROM_SHELL',
        FROM_OUTER: 'outer',
        BRACED: 'shell',
        OUTER: 'outer',
        SET: 'shell',
        FROM_OWN: '',
        OWN: 'own',
      },
      diagnostics: [],
    })
  })
})
