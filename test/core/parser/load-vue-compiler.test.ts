import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { realpath, symlink, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { loadVueCompiler } from '../../../core/parser/load-vue-compiler'
import { locatePackage } from '../../../core/files/locate-package'
import { writePackage } from '../../helpers/write-package'

vi.mock(import('../../../core/files/locate-package'), async importOriginal => {
  let actual = await importOriginal()
  return { locatePackage: vi.fn(actual.locatePackage) }
})

/**
 * Source of a stand-in for the compiler, whose `parse` names the project.
 */
const COMPILER =
  "export function parse() { return 'project' }\nexport function compile() {}\n"

/**
 * Root of the temporary project of the current test.
 */
let root = ''

/**
 * Installs a stand-in for `@vue/compiler-dom` in the `node_modules` of a
 * directory.
 *
 * @param directory - Directory whose `node_modules` gets the package.
 * @param version - Version of the package.
 * @param source - Source of its entry.
 */
async function installCompiler(
  directory: string,
  version: string,
  source = COMPILER,
): Promise<void> {
  await writePackage(
    path.join(directory, 'node_modules/@vue/compiler-dom'),
    { exports: { '.': './index.js' }, type: 'module', version },
    { 'index.js': source },
  )
}

describe('loadVueCompiler', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-vue-')))
  })

  afterEach(async () => {
    vi.mocked(locatePackage).mockClear()
    await rm(root, { recursive: true, force: true })
  })

  it('loads the compiler of the project once', async () => {
    await installCompiler(root, '3.5.13')
    let compiler = await loadVueCompiler(root)

    expect(compiler?.parse('')).toBe('project')
    await expect(loadVueCompiler(root)).resolves.toBe(compiler)
    expect(locatePackage).toHaveBeenCalledTimes(2)
  })

  it('finds the compiler of the vue of the project, which pnpm keeps out of its root', async () => {
    let store = path.join(root, 'node_modules/.pnpm/vue@3.5.13/node_modules')
    await writePackage(path.join(store, 'vue'), { name: 'vue' })
    await installCompiler(path.dirname(store), '3.5.13')
    await symlink(path.join(store, 'vue'), path.join(root, 'node_modules/vue'))

    let compiler = await loadVueCompiler(root)

    expect(compiler?.parse('')).toBe('project')
  })

  it('falls back to the compiler next to mootant', async () => {
    await writePackage(path.join(root, 'node_modules/vue'), { name: 'vue' })
    let compiler = await loadVueCompiler(root)

    expect(compiler?.parse).toBeTypeOf('function')
    expect(compiler?.compile).toBeTypeOf('function')
    expect(locatePackage).toHaveBeenLastCalledWith(
      '@vue/compiler-dom',
      path.resolve(import.meta.dirname, '../../../core/parser'),
    )
  })

  it('gives null when @vue/compiler-dom is not installed', async () => {
    vi.mocked(locatePackage)
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(null)
      .mockReturnValueOnce(null)

    await expect(loadVueCompiler(root)).resolves.toBeNull()
  })

  it.each([
    ['3.3.13', false],
    ['3.4.38', false],
    ['2.7.16', false],
    ['3.5.0', true],
    ['4.0.0', true],
  ])('checks the version %s', async (version, supported) => {
    await installCompiler(root, version)

    expect((await loadVueCompiler(root)) !== null).toBe(supported)
  })

  it('gives null when the compiler cannot be imported', async () => {
    await installCompiler(root, '3.5.13', "throw new Error('broken')\n")

    await expect(loadVueCompiler(root)).resolves.toBeNull()
  })
})
