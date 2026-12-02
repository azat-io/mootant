import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { writeMainThreadPreload } from '../../../adapters/node-test/write-main-thread-preload'

describe('writeMainThreadPreload', () => {
  let directory = ''

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('writes a module that requires the preload in the main thread only and leaves the require cache', async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-main-thread-'))
    let preload = path.join(directory, 'preload.mjs')
    let loader = path.join(directory, 'loader.mjs')
    await writeFile(
      preload,
      "import { isMainThread } from 'node:worker_threads'\nconsole.log('preload in the main thread: ' + isMainThread)\n",
    )
    await writeFile(
      loader,
      'export function load(url, context, nextLoad) {\n  return nextLoad(url, context)\n}\n',
    )

    let file = writeMainThreadPreload(path.join(directory, 'work'), preload)

    expect(file).toBe(path.join(directory, 'work', 'preload.cjs'))

    let child = spawnSync(
      process.execPath,
      [
        '--require',
        file,
        '--experimental-loader',
        pathToFileURL(loader).href,
        '--eval',
        "console.log('cached: ' + Object.keys(require.cache).some(key => key.endsWith('preload.cjs')))",
      ],
      { encoding: 'utf8', timeout: 10_000 },
    )

    expect(child.stdout).toBe(
      'preload in the main thread: true\ncached: false\n',
    )
  })
})
