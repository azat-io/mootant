import type { createJiti } from 'jiti'

import { pathToFileURL } from 'node:url'

import { locatePackage } from '../files/locate-package'
import { resolveExport } from '../files/resolve-export'

/**
 * Imports `jiti`, an optional peer dependency, for a configuration file: the
 * copy Node.js finds from the directory of the file, else the one next to
 * mootant.
 *
 * @param directory - Directory of the configuration file.
 * @returns The module of `jiti`, empty when neither place has it.
 * @throws {Error} When the package is there but cannot be imported.
 */
export async function importJiti(
  directory: string,
): Promise<{ createJiti?: typeof createJiti }> {
  let found =
    locatePackage('jiti', directory) ??
    locatePackage('jiti', import.meta.dirname)
  if (found === null) {
    return {}
  }
  return (await import(pathToFileURL(resolveExport(found, '.')).href)) as {
    createJiti?: typeof createJiti
  }
}
