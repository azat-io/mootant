import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { getPreloadPath } from '../../../adapters/mocha/get-preload-path'

/**
 * Temporary directory of the current test.
 */
let directory = ''

describe('getPreloadPath', () => {
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('finds the source preload next to the adapter', () => {
    expect(getPreloadPath()).toBe(
      path.resolve(
        import.meta.dirname,
        '../../../adapters/mocha/preload/preload.ts',
      ),
    )
  })

  it('prefers the built preload', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-dist-'))
    await mkdir(path.join(directory, 'preload'))
    await writeFile(path.join(directory, 'preload', 'preload.js'), '')

    expect(getPreloadPath(directory)).toBe(
      path.join(directory, 'preload', 'preload.js'),
    )
  })
})
