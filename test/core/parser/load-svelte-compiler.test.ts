import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { realpath, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { loadSvelteCompiler } from '../../../core/parser/load-svelte-compiler'
import { locatePackage } from '../../../core/files/locate-package'
import { writePackage } from '../../helpers/write-package'

vi.mock(import('../../../core/files/locate-package'), async importOriginal => {
  let actual = await importOriginal()
  return { locatePackage: vi.fn(actual.locatePackage) }
})

/**
 * Root of the temporary project of the current test.
 */
let root = ''

/**
 * Installs a stand-in for Svelte in the project.
 *
 * @param compiler - Source of its `svelte/compiler` entry.
 */
async function installSvelte(compiler: string): Promise<void> {
  await writePackage(
    path.join(root, 'node_modules/svelte'),
    { exports: { './compiler': './compiler.js' }, type: 'module' },
    { 'compiler.js': compiler },
  )
}

describe('loadSvelteCompiler', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-svelte-')))
  })

  afterEach(async () => {
    vi.mocked(locatePackage).mockClear()
    await rm(root, { recursive: true, force: true })
  })

  it('loads the compiler of the project once', async () => {
    await installSvelte(
      "export let VERSION = '5.1.0'\nexport function parse() { return 'project' }\nexport function compile() {}\n",
    )
    let compiler = await loadSvelteCompiler(root)

    expect(compiler?.parse('')).toBe('project')
    await expect(loadSvelteCompiler(root)).resolves.toBe(compiler)
    expect(locatePackage).toHaveBeenCalledExactlyOnceWith('svelte', root)
  })

  it('falls back to the compiler next to mootant', async () => {
    let compiler = await loadSvelteCompiler(root)

    expect(compiler?.parse).toBeTypeOf('function')
    expect(compiler?.compile).toBeTypeOf('function')
    expect(locatePackage).toHaveBeenLastCalledWith(
      'svelte',
      path.resolve(import.meta.dirname, '../../../core/parser'),
    )
  })

  it('gives null when svelte is not installed', async () => {
    vi.mocked(locatePackage).mockReturnValueOnce(null).mockReturnValueOnce(null)

    await expect(loadSvelteCompiler(root)).resolves.toBeNull()
  })

  it('gives null for Svelte 4, whose parser has no modern tree', async () => {
    await installSvelte("export let VERSION = '4.2.20'\n")

    await expect(loadSvelteCompiler(root)).resolves.toBeNull()
  })

  it('gives null when the compiler cannot be imported', async () => {
    await installSvelte("throw new Error('broken')\n")

    await expect(loadSvelteCompiler(root)).resolves.toBeNull()
  })
})
