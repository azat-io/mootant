import { afterEach, describe, expect, it, vi } from 'vitest'

import { findScriptCommand } from '../../../adapters/shared/find-script-command'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * What a reader was handed.
 */
interface Reading {
  /**
   * `NAME=value` words of each `export` before the command.
   */
  exported: string[][]

  /**
   * Words of the command.
   */
  words: string[]
}

/**
 * Takes any command.
 *
 * @param words - Words of the command.
 * @param exported - `NAME=value` words of each `export` before it.
 * @returns What it was handed.
 */
function readAny(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): Reading {
  return { exported: exported.map(group => [...group]), words: [...words] }
}

/**
 * Takes a command whose binary is `run`.
 *
 * @param words - Words of the command.
 * @param exported - `NAME=value` words of each `export` before it.
 * @returns What it was handed, or null for another command.
 */
function readRun(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): Reading | null {
  return words[0] === 'run' ? readAny(words, exported) : null
}

describe('findScriptCommand', () => {
  afterEach(() => {
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
  })

  it('gives what the reader gave for the first command it takes, in the order of the lines and their commands', () => {
    expect(
      findScriptCommand(
        ['lint && build', 'test; run first && run second', 'run third'],
        readRun,
      ),
    ).toStrictEqual({ words: ['run', 'first'], exported: [] })
  })

  it('hands a command the variables of each export before it in its line, one list per export', () => {
    expect(
      findScriptCommand(
        ['export A=1 B C=2; build; export D=$A && run --ci'],
        readRun,
      ),
    ).toStrictEqual({
      exported: [['A=1', 'C=2'], ['D=$A']],
      words: ['run', '--ci'],
    })
  })

  it('hands a command each variable set alone before it in its line as an export of its own when an export before it named the name, with or without a value, or mootant inherits it, and keeps any other to the shell', () => {
    vi.stubEnv('INHERITED', 'old')
    vi.stubEnv('LOCAL', undefined)
    vi.stubEnv('NAMED', undefined)

    expect(
      findScriptCommand(
        ['export NAMED; LOCAL=1 NAMED=2 INHERITED=$LOCAL && build; run'],
        readRun,
      ),
    ).toStrictEqual({
      exported: [[], ['NAMED=2'], ['INHERITED=$LOCAL']],
      words: ['run'],
    })
  })

  it('keeps to the shell a variable set alone under a name that process.env only inherits', () => {
    expect(
      findScriptCommand(['toString=1 constructor=2; run'], readRun),
    ).toStrictEqual({ words: ['run'], exported: [] })
  })

  it('reads no export as a command, and hands the exports of a line to no other line', () => {
    expect(
      findScriptCommand(['export A=1', 'export B=2; run'], readAny),
    ).toStrictEqual({ exported: [['B=2']], words: ['run'] })
  })

  it('marks a $ the shell keeps as written, in single quotes or after a backslash', () => {
    expect(
      findScriptCommand([String.raw`run '$A' \$B "$C"`], readAny),
    ).toStrictEqual({
      words: ['run', `${KEPT}$A`, `${KEPT}$B`, '$C'],
      exported: [],
    })
  })

  it('gives null when the reader takes no command', () => {
    expect(
      findScriptCommand(['build && lint', 'export A=1'], readRun),
    ).toBeNull()
  })
})
