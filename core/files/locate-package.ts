import { realpathSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

/**
 * Finds an installed package as Node.js finds it from a directory: in the
 * `node_modules` of the directory or of a directory above it. The package is
 * found by its `package.json`, as `require` finds that file, or, when its
 * `exports` keep the file out, in the folders `require` searches.
 *
 * @param name - Name of the package, scoped or not.
 * @param directory - Directory to look from.
 * @returns Real path of the directory of the package, or null when it is not
 *   installed there.
 */
export function locatePackage(name: string, directory: string): string | null {
  let require = createRequire(path.join(directory, 'package.json'))
  let found: undefined | string
  try {
    found = path.dirname(require.resolve(`${name}/package.json`))
  } catch {
    found = require.resolve
      .paths(name)
      ?.map(folder => path.join(folder, name))
      .find(candidate => existsSync(path.join(candidate, 'package.json')))
  }
  return found === undefined ? null : realpathSync(found)
}
