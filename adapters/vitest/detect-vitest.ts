import { readFile } from 'node:fs/promises'
import path from 'node:path'

import type { VitestModules } from './types/vitest-modules'

import { locatePackage } from '../../core/files/locate-package'
import { resolveExport } from '../../core/files/resolve-export'

/**
 * Vitest found in a project.
 */
interface VitestDetection {
  /**
   * Files of `vitest` and `vitest/runtime` that mootant's runner imports in
   * Vitest's workers, or null when Vitest is missing or unsupported.
   */
  modules: VitestModules | null

  /**
   * Version of Vitest, or null when it is not installed.
   */
  version: string | null

  /**
   * Absolute path of the `vitest/node` entry, or null when Vitest is missing or
   * unsupported.
   */
  node: string | null

  /**
   * Whether Vitest is installed in a supported version.
   */
  available: boolean
}

/**
 * Finds the Vitest a project would run: the copy resolved from the project
 * root, never the one next to mootant, with the files a plain import of each of
 * its entries loads.
 *
 * @param root - Project root.
 * @returns Version and entries of Vitest, and whether mootant supports it
 *   (major version 5).
 * @throws {Error} When Vitest 5 lacks one of the entries mootant imports.
 */
export async function detectVitest(root: string): Promise<VitestDetection> {
  let directory = locatePackage('vitest', root)
  if (directory === null) {
    return { available: false, modules: null, version: null, node: null }
  }
  let { version } = JSON.parse(
    await readFile(path.join(directory, 'package.json'), 'utf8'),
  ) as {
    version: string
  }
  if (version.split('.', 1)[0] !== '5') {
    return { available: false, modules: null, node: null, version }
  }
  return {
    modules: {
      runtime: resolveExport(directory, './runtime'),
      vitest: resolveExport(directory, '.'),
    },
    node: resolveExport(directory, './node'),
    available: true,
    version,
  }
}
