import { realpath, symlink, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { locatePackage } from '../../../core/files/locate-package'
import { writePackage } from '../../helpers/write-package'

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('locatePackage', () => {
  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-locate-')),
    )
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('finds a package in the node_modules of a directory above', async () => {
    let target = path.join(directory, 'node_modules', '@scope', 'tool')
    await writePackage(target, { name: '@scope/tool' })
    let nested = path.join(directory, 'packages', 'app')
    await mkdir(nested, { recursive: true })

    expect(locatePackage('@scope/tool', nested)).toBe(target)
  })

  it('returns the real path of a linked package', async () => {
    let target = path.join(directory, 'store', 'tool')
    await writePackage(target, { name: 'tool' })
    await mkdir(path.join(directory, 'node_modules'))
    await symlink(target, path.join(directory, 'node_modules', 'tool'))

    expect(locatePackage('tool', directory)).toBe(target)
  })

  it('finds the nearest package when its exports keep package.json out', async () => {
    await writePackage(path.join(directory, 'node_modules', 'tool'), {
      exports: { './package.json': './package.json' },
    })
    let nested = path.join(directory, 'app')
    let target = path.join(nested, 'node_modules', 'tool')
    await writePackage(target, { exports: { '.': './index.js' } })

    expect(locatePackage('tool', nested)).toBe(target)
  })

  it('returns null for a package that is not installed', async () => {
    await mkdir(path.join(directory, 'node_modules', 'tool'), {
      recursive: true,
    })

    expect(locatePackage('tool', directory)).toBeNull()
    expect(locatePackage('missing', directory)).toBeNull()
  })
})
