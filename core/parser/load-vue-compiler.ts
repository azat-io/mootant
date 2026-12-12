import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { VueCompiler } from '../../types/source/vue-compiler'

import { locatePackage } from '../files/locate-package'
import { resolveExport } from '../files/resolve-export'

/**
 * Package of Vue's template compiler.
 */
const COMPILER = '@vue/compiler-dom'

/**
 * Pending or finished loads of the compiler by project root, shared by every
 * caller of the process.
 */
let loading = new Map<string, Promise<VueCompiler | null>>()

/**
 * Imports `@vue/compiler-dom`, an optional peer dependency, on first use for a
 * project and keeps it: the copy Node.js finds from the project root, else the
 * one the project's `vue` uses, which is all a project of pnpm sees, else the
 * one next to mootant. Runs without Vue components never load it. Versions
 * before 3.5 are not used: their compiler reads `Symbol` in a template as a
 * property of the component, which breaks the check of every mutant site.
 *
 * @param root - Project root.
 * @returns The compiler, or null when version 3.5 or later cannot be loaded.
 */
export async function loadVueCompiler(
  root: string,
): Promise<VueCompiler | null> {
  let pending = loading.get(root)
  if (pending === undefined) {
    pending = importCompiler(root)
    loading.set(root, pending)
  }
  return await pending
}

/**
 * Reads the version of the compiler's package and imports a supported one.
 *
 * @param root - Project root.
 * @returns The compiler, or null when it is not installed, when the import
 *   fails or when the version is older than 3.5.
 */
async function importCompiler(root: string): Promise<VueCompiler | null> {
  try {
    let vue = locatePackage('vue', root)
    let directory =
      locatePackage(COMPILER, root) ??
      (vue === null ? null : locatePackage(COMPILER, vue)) ??
      locatePackage(COMPILER, import.meta.dirname)
    if (directory === null) {
      return null
    }
    let { version } = JSON.parse(
      readFileSync(path.join(directory, 'package.json'), 'utf8'),
    ) as { version: string }
    let [major = 0, minor = 0] = version
      .split('.')
      .map(part => Number.parseInt(part, 10))
    if (major > 3 || (major === 3 && minor >= 5)) {
      return (await import(
        pathToFileURL(resolveExport(directory, '.')).href
      )) as VueCompiler
    }
    return null
  } catch {
    return null
  }
}
