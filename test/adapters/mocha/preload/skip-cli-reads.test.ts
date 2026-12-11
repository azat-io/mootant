import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { skipCliReads } from '../../../../adapters/mocha/preload/skip-cli-reads'

/**
 * A module as `Module.prototype._compile` gets it.
 */
interface FakeModule {
  /**
   * Runs the code of the module, here the body that the text names.
   *
   * @param content - Text of the module, here the name of a body.
   * @param filename - Absolute path of the module.
   * @returns What the body returns.
   */
  _compile(content: string, filename: string): unknown

  /**
   * What the module exports.
   */
  exports: Record<string, unknown>
}

/**
 * Directory of `lib` of a fake Mocha.
 */
const LIB = path.resolve('/project/node_modules/mocha/lib')

/**
 * The names a unit skips now and then.
 */
const SKIPPED = ['OTHER', '_', 'SHELL', 'TERM_PROGRAM', 'ZSH_NAME']

/**
 * Sets the patch up on a prototype whose `_compile` runs the body that the text
 * names, as Node runs a module's code.
 *
 * @param bodies - Code of each module by its text, given the module.
 * @returns The names skipped now, and a maker of modules of the prototype.
 */
function patch(bodies: Record<string, (module: FakeModule) => unknown>): {
  create(): FakeModule
  skipped: Set<string>
} {
  let prototype = {
    /**
     * Runs the body that the text names.
     *
     * @param content - Name of the body.
     * @returns What the body returns.
     */
    _compile(this: FakeModule, content: string): unknown {
      return bodies[content]!(this)
    },
  }
  let skipped = new Set(['OTHER'])
  skipCliReads({ mocha: path.join(LIB, 'mocha.js'), prototype, skipped })
  return {
    create: () =>
      Object.assign(Object.create(prototype) as FakeModule, { exports: {} }),
    skipped,
  }
}

describe('skipCliReads', () => {
  it("skips the terminal's variables while Mocha's command line runs, but while it merges the options, and counts them again after", () => {
    let seen: string[][] = []
    let { skipped, create } = patch({
      cli: () => {
        seen.push([...skipped])
        create()._compile('helper', path.join(LIB, 'cli', 'commands.js'))
        let options = create()
        options._compile('options', path.join(LIB, 'cli', 'options.js'))
        let merge = options.exports['loadOptions'] as (
          this: unknown,
          ...given: unknown[]
        ) => unknown
        let merged = merge.call('mocha', ['--spec', 'a.js'])
        seen.push([...skipped])
        return merged
      },
      options: module => {
        seen.push([...skipped])
        module.exports['loadOptions'] = function (
          this: unknown,
          ...given: unknown[]
        ): unknown {
          seen.push([...skipped])
          return { self: this, given }
        }
      },
      helper: () => {
        seen.push([...skipped])
      },
    })
    let other = create()._compile('helper', path.join(LIB, 'mocha.js'))
    let result = create()._compile('cli', path.join(LIB, 'cli', 'cli.js'))

    expect(other).toBeUndefined()
    expect(result).toStrictEqual({ given: [['--spec', 'a.js']], self: 'mocha' })
    expect(seen).toStrictEqual([
      ['OTHER'],
      SKIPPED,
      SKIPPED,
      SKIPPED,
      ['OTHER'],
      SKIPPED,
    ])
    expect([...skipped]).toStrictEqual(['OTHER'])
  })

  it('counts the variables again after the command line or the merge of the options throws, and while the options merge outside the command line', () => {
    let seen: string[][] = []
    let { skipped, create } = patch({
      cli: () => {
        let inner = create()
        inner._compile('options', path.join(LIB, 'cli', 'options.js'))
        let merge = inner.exports['loadOptions'] as () => unknown
        try {
          merge()
        } catch {
          seen.push([...skipped])
        }
        throw new Error('Mocha failed')
      },
      options: module => {
        module.exports['loadOptions'] = () => {
          seen.push([...skipped])
          throw new Error('Bad rc file')
        }
      },
    })
    let options = create()
    options._compile('options', path.join(LIB, 'cli', 'options.js'))
    let loadOptions = options.exports['loadOptions'] as () => unknown

    expect(() => loadOptions()).toThrow('Bad rc file')
    expect([...skipped]).toStrictEqual(['OTHER'])
    expect(() =>
      create()._compile('cli', path.join(LIB, 'cli', 'cli.js')),
    ).toThrow('Mocha failed')
    expect(seen).toStrictEqual([['OTHER'], ['OTHER'], SKIPPED])
    expect([...skipped]).toStrictEqual(['OTHER'])
  })
})
