import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { realpath, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { locatePackage } from '../../../core/files/locate-package'
import { importJiti } from '../../../core/config/import-jiti'
import { writePackage } from '../../helpers/write-package'

vi.mock(import('../../../core/files/locate-package'), async importOriginal => {
  let actual = await importOriginal()
  return { locatePackage: vi.fn(actual.locatePackage) }
})

/**
 * Temporary directory of the configuration file of the current test.
 */
let directory = ''

describe('importJiti', () => {
  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-jiti-')),
    )
  })

  afterEach(async () => {
    vi.mocked(locatePackage).mockClear()
    await rm(directory, { recursive: true, force: true })
  })

  it('imports the jiti found from the directory of the file', async () => {
    await writePackage(
      path.join(directory, 'node_modules/jiti'),
      { exports: { '.': { import: './jiti.mjs' } } },
      { 'jiti.mjs': "export function createJiti() { return 'project' }\n" },
    )
    let jiti = await importJiti(directory)

    expect(jiti.createJiti?.('')).toBe('project')
  })

  it('falls back to the jiti next to mootant', async () => {
    let jiti = await importJiti(directory)

    expect(jiti.createJiti).toBeTypeOf('function')
    expect(locatePackage).toHaveBeenLastCalledWith(
      'jiti',
      path.resolve(import.meta.dirname, '../../../core/config'),
    )
  })

  it('gives an empty module when jiti is not installed', async () => {
    vi.mocked(locatePackage).mockReturnValueOnce(null).mockReturnValueOnce(null)

    await expect(importJiti(directory)).resolves.toStrictEqual({})
  })
})
