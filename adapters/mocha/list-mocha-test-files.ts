import { realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { MochaHandle } from './types/mocha-handle'

import { compareCodeUnits } from '../../core/compare-code-units'
import { listSetupFiles } from '../shared/list-setup-files'

/**
 * Extension of an rc file that Mocha runs as code.
 */
const CODE_CONFIG = /\.[cm]?js$/u

/**
 * Lists what mootant must never mutate in a Mocha project: the test files the
 * inspect found, the `--file` files, an rc file that Mocha runs as code, and
 * inside the root the `--require` modules that Mocha requires by path, the
 * modules that Node flags load by path (`listSetupFiles`), and the files that
 * Mocha requires for the `ui` and the `reporter`, as the inspect found them. As
 * in Mocha, a `--require` value is a path when it names a file or a directory
 * from the root, or does with `.js` added, and the name of a package otherwise.
 * A path names the file `require.resolve` finds for it, and one that names no
 * file is left out, as Node or Mocha fails to load it.
 *
 * @param handle - Live session, with what the inspect found and the project
 *   root, which the paths of the options start from.
 * @param flags - Node flags of the run without mootant's preload: those of
 *   `NODE_OPTIONS`, of the command and of Mocha's options.
 * @returns Real absolute paths, sorted, each once.
 */
export async function listMochaTestFiles(
  handle: Pick<MochaHandle, 'context' | 'inspect'>,
  flags: readonly string[],
): Promise<string[]> {
  let { inspect, context } = handle
  let { root } = context
  let { resolve } = createRequire(path.join(root, 'package.json'))

  /**
   * Finds the file Node's `require` loads for a path.
   *
   * @param file - Absolute path.
   * @returns The file, or none when the path names none.
   */
  function find(file: string): string[] {
    try {
      return [resolve(file)]
    } catch {
      return []
    }
  }

  let inside = `${await realpath(root)}${path.sep}`
  let required = await Promise.all(
    [
      ...(inspect.options.require ?? []).flatMap(name => {
        let file = path.resolve(root, name)
        return existsSync(file) || existsSync(`${file}.js`) ? find(file) : []
      }),
      ...listSetupFiles(root, flags).flatMap(find),
      ...inspect.plugins,
    ].map(file => realpath(file)),
  )
  let listed = await Promise.all(
    [
      ...inspect.files,
      ...inspect.setup.flatMap(find),
      ...(inspect.config !== null && CODE_CONFIG.test(inspect.config) ?
        [inspect.config]
      : []),
    ].map(file => realpath(file)),
  )
  return [
    ...new Set([
      ...listed,
      ...required.filter(file => file.startsWith(inside)),
    ]),
  ].toSorted(compareCodeUnits)
}
