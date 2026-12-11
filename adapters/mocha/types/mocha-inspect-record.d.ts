/* Cspell:words unparser */

import type { MochaOptions } from './mocha-options'

/**
 * What the inspect found that a run of the project's Mocha runs, the one record
 * of its test process.
 */
export interface MochaInspectRecord {
  /**
   * What the child that `bin/mocha.js` spawns for `node-option` or Node flags
   * among the options gets besides them: Mocha's other options as that Mocha's
   * own unparser writes them, `--no-config --no-package` among them, and the
   * variables in which the environment it inherits differs from the units',
   * with their values, or removed, as null. The preload writes the whole
   * environment, which `inspectMocha` narrows. Null when `bin/mocha.js` runs
   * Mocha in its own process, and under `_mocha`.
   */
  child: { env: Record<string, string | null>; args: string[] } | null

  /**
   * Options of the run as Mocha's `loadOptions` merges them from the command
   * line, `MOCHA_OPTIONS`, the rc file, `package.json` and Mocha's defaults,
   * with the spec in `_`.
   */
  options: MochaOptions

  /**
   * Absolute path of the rc file Mocha reads: the one `--config` names, else
   * the one Mocha finds; null with `--no-config` or when it finds none.
   */
  config: string | null

  /**
   * Whether Mocha's timeouts stay on: false when the binary of the command
   * moves Node flags and one of the options Mocha calls Node's, or a
   * `node-option` value, is `inspect` or `inspect-brk`, as `bin/mocha.js` then
   * turns them off over any `--timeout`; true under `_mocha`.
   */
  timeouts: boolean

  /**
   * Absolute paths of the files that Mocha requires for the `ui` and the
   * `reporter` when they are not among its own, as `validateLegacyPlugin` finds
   * them: by `require.resolve` from Mocha's `lib/cli`, else as a path from the
   * working directory.
   */
  plugins: string[]

  /**
   * Absolute paths of the files the spec matches, in Mocha's order, without the
   * setup files.
   */
  files: string[]

  /**
   * Absolute paths of the `--file` files, which Mocha loads first, in order.
   */
  setup: string[]

  /**
   * Tag of the one record the inspect writes.
   */
  kind: 'inspect'

  /**
   * Node flags that the binary of the command moves from Mocha's options onto
   * Node's command line, as `bin/mocha.js` does: the `node-option` values, else
   * the options Mocha calls Node's; empty under `_mocha`.
   */
  node: string[]
}
