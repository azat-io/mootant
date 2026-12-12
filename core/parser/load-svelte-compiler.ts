import { pathToFileURL } from 'node:url'

import type { SvelteCompiler } from '../../types/source/svelte-compiler'

import { locatePackage } from '../files/locate-package'
import { resolveExport } from '../files/resolve-export'

/**
 * Pending or finished loads of the compiler by project root, shared by every
 * caller of the process.
 */
let loading = new Map<string, Promise<SvelteCompiler | null>>()

/**
 * Imports `svelte/compiler`, an optional peer dependency, on first use for a
 * project and keeps it: the copy Node.js finds from the project root, else the
 * one next to mootant. Runs without Svelte components never load it. Svelte 4
 * is not used: its parser has no modern tree of the template.
 *
 * @param root - Project root.
 * @returns The compiler, or null when Svelte 5 or later cannot be loaded.
 */
export async function loadSvelteCompiler(
  root: string,
): Promise<SvelteCompiler | null> {
  let pending = loading.get(root)
  if (pending === undefined) {
    pending = importCompiler(root)
    loading.set(root, pending)
  }
  return await pending
}

/**
 * Imports the compiler.
 *
 * @param root - Project root.
 * @returns The compiler, or null when Svelte is not installed, when the import
 *   fails or when the version is older than 5.
 */
async function importCompiler(root: string): Promise<SvelteCompiler | null> {
  try {
    let directory =
      locatePackage('svelte', root) ??
      locatePackage('svelte', import.meta.dirname)
    if (directory === null) {
      return null
    }
    let compiler = (await import(
      pathToFileURL(resolveExport(directory, './compiler')).href
    )) as { VERSION: string } & SvelteCompiler
    return Number.parseInt(compiler.VERSION, 10) >= 5 ? compiler : null
  } catch {
    return null
  }
}
