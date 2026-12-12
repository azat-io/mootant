import { writeFile, realpath, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { detectVitest } from '../../../adapters/vitest/detect-vitest'
import { locatePackage } from '../../../core/files/locate-package'

vi.mock(import('../../../core/files/locate-package'), async importOriginal => {
  let actual = await importOriginal()
  return { locatePackage: vi.fn(actual.locatePackage) }
})

describe('detectVitest', () => {
  it('finds Vitest 5 of the project with the files of its entries', async () => {
    let root = path.resolve(import.meta.dirname, '../../..')
    let require = createRequire(path.join(root, 'package.json'))
    let node = require.resolve('vitest/node')
    let detection = await detectVitest(root)

    expect(detection).toStrictEqual({
      modules: {
        vitest: path.join(path.dirname(node), 'index.js'),
        runtime: require.resolve('vitest/runtime'),
      },
      version: expect.stringMatching(/^5\./u) as string,
      available: true,
      node,
    })
  })

  it('reports a missing or unsupported Vitest', async () => {
    let root = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-detect-')),
    )
    vi.mocked(locatePackage).mockReturnValueOnce(null)

    await expect(detectVitest(root)).resolves.toStrictEqual({
      available: false,
      modules: null,
      version: null,
      node: null,
    })

    let directory = path.join(root, 'node_modules/vitest')
    await mkdir(directory, { recursive: true })
    await writeFile(
      path.join(directory, 'package.json'),
      '{"name":"vitest","version":"4.1.0"}',
    )

    await expect(detectVitest(root)).resolves.toStrictEqual({
      available: false,
      version: '4.1.0',
      modules: null,
      node: null,
    })

    await writeFile(
      path.join(directory, 'package.json'),
      '{"name":"vitest","version":"5.0.0","exports":{"./package.json":"./package.json"}}',
    )

    await expect(detectVitest(root)).rejects.toThrow(
      `The exports of ${path.join(directory, 'package.json')} leave out ./runtime.`,
    )

    await rm(root, { recursive: true })
  })
})
