/* Cspell:words unparse unparser */

import { createRequire } from 'node:module'
import path from 'node:path'

import type { MochaInspectRecord } from '../types/mocha-inspect-record'
import type { MochaInspectUnit } from '../types/mocha-inspect-unit'
import type { MochaOptions } from '../types/mocha-options'

/**
 * Reads what a run of the project's Mocha runs, with the modules of that Mocha
 * the unit names, as its command line reads it in the project root. The options
 * are those `loadOptions` merges from Mocha's arguments, `MOCHA_OPTIONS`, the
 * rc file, `package.json` and Mocha's defaults. The rc file is the one the last
 * `--config` names, none after a later `--no-config`, else the one `findConfig`
 * finds. The test files are those `collectFiles` lists with the defaults of
 * Mocha's run, the spec `test` when the options give none; Mocha before 10.5.1
 * lists them as an array, later ones in `files`. It lists the `--file` files
 * first, which are the setup and never count among the files of the spec. It
 * finds, without loading them, the files that Mocha requires for a `ui` and a
 * `reporter` that are not among Mocha's own (`findPlugin`). Node flags are
 * split as `bin/mocha.js` splits them: the `node-option` values, else the
 * options that `isNodeFlag` calls Node's, by their names without `v8-`. Mocha's
 * timeouts go off, as `bin/mocha.js` then turns them off over any `--timeout`,
 * when such a name or a `node-option` value is one that `impliesNoTimeouts`
 * takes: `inspect` or `inspect-brk`. When there are `node-option` values or
 * Node flags, `bin/mocha.js` spawns a child, and the record holds what that
 * child gets besides its Node flags: the other options, with the timeout at 0
 * when timeouts go off, written back into arguments by that Mocha's own
 * unparser, as `bin/mocha.js` writes them (Mocha 12's `unparseMochaArgs`, else
 * yargs-unparser with the aliases of `run-option-metadata`), and the
 * environment as loading the options left it, which the child inherits. A
 * binary that moves no Node flags keeps the timeouts and spawns no child. No
 * module of the project runs, but for a JS rc file.
 *
 * @param unit - Modules of the project's Mocha, and whether the binary moves
 *   Node flags.
 * @param argv - Mocha's arguments, as its command line has them.
 * @returns The record of the inspect.
 */
export function inspectOptions(
  unit: MochaInspectUnit,
  argv: string[],
): MochaInspectRecord {
  let { modules } = unit
  let load = createRequire(modules.mocha)
  let { loadOptions } = load(modules.options) as {
    loadOptions(given: string[]): MochaOptions
  }
  let { findConfig } = load(modules.config) as {
    findConfig(): undefined | string
  }
  let collectFiles = load(modules.collectFiles) as (input: {
    extension: string[]
    recursive: boolean
    ignore: string[]
    file: string[]
    spec: string[]
    sort: boolean
  }) => { files: string[] } | string[]
  let { impliesNoTimeouts, unparseNodeFlags, isNodeFlag } = load(
    modules.nodeFlags,
  ) as {
    unparseNodeFlags(flags: Record<string, unknown>): string[]
    impliesNoTimeouts(name: string): boolean
    isNodeFlag(name: string): boolean
  }
  let unparse = load(modules.unparse) as
    | ((
        bucket: Record<string, unknown>,
        options: { alias: Record<string, string[]> },
      ) => string[])
    | { unparseMochaArgs(bucket: Record<string, unknown>): string[] }
  let options = loadOptions(argv)
  let environment = { ...process.env } as Record<string, string>
  let named: undefined | string | false
  for (let [index, word] of argv.entries()) {
    if (word === '--no-config') {
      named = false
    } else if (word === '--config') {
      named = argv[index + 1]
    } else if (word.startsWith('--config=')) {
      named = word.slice('--config='.length)
    }
  }
  let found = named ?? findConfig()
  let {
    'node-option': nodeOption,
    recursive = false,
    extension = [],
    sort = false,
    ignore = [],
    file = [],
    _: spec,
  } = options
  let setup = file.map(item => path.resolve(item))
  let collected = collectFiles({
    spec: spec.length > 0 ? spec : ['test'],
    extension,
    recursive,
    ignore,
    file,
    sort,
  })
  let { interfaces, reporters } = load(modules.mocha) as {
    interfaces: Record<string, unknown>
    reporters: Record<string, unknown>
  }
  let { resolve } = createRequire(modules.options)

  /**
   * Finds the file that Mocha requires for a `ui` or `reporter`, as
   * `validateLegacyPlugin` does from its `lib/cli`: the one `require.resolve`
   * finds for the value, else the one it finds for the value as a path from the
   * working directory.
   *
   * @param value - Value of the option.
   * @param names - Mocha's own interfaces or reporters, by name.
   * @returns The file, or none for one of Mocha's own names, for a list, and
   *   for a value that names no file, which Mocha fails to load.
   */
  function findPlugin(
    value: unknown,
    names: Record<string, unknown>,
  ): string[] {
    if (typeof value !== 'string' || Object.hasOwn(names, value)) {
      return []
    }
    for (let request of [value, path.resolve(value)]) {
      try {
        return [resolve(request)]
      } catch {}
    }
    return []
  }

  let node: string[] = []
  let timeouts = true
  let child: MochaInspectRecord['child'] = null
  if (unit.moves) {
    let flags: Record<string, unknown> = {}
    let rest: Record<string, unknown> = {}
    for (let [name, value] of Object.entries(options)) {
      if (isNodeFlag(name)) {
        flags[name.startsWith('v8-') ? name.slice(3) : name] = value
      } else if (name !== 'node-option') {
        rest[name] = value
      }
    }
    node = nodeOption?.map(value => `--${value}`) ?? unparseNodeFlags(flags)
    timeouts = [...Object.keys(flags), ...(nodeOption ?? [])].every(
      name => !impliesNoTimeouts(name),
    )
    if (!timeouts) {
      rest['timeout'] = 0
    }
    if (nodeOption !== undefined || Object.keys(flags).length > 0) {
      if (typeof unparse === 'function') {
        let { aliases } = load('./cli/run-option-metadata') as {
          aliases: Record<string, string[]>
        }
        child = { args: unparse(rest, { alias: aliases }), env: environment }
      } else {
        child = { args: unparse.unparseMochaArgs(rest), env: environment }
      }
    }
  }
  return {
    plugins: [
      ...findPlugin(options['ui'], interfaces),
      ...findPlugin(options['reporter'], reporters),
    ],
    files: (Array.isArray(collected) ? collected : collected.files).filter(
      item => !setup.includes(item),
    ),
    config: typeof found === 'string' ? path.resolve(found) : null,
    kind: 'inspect',
    timeouts,
    options,
    child,
    setup,
    node,
  }
}
