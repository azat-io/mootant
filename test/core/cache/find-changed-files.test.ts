import {
  writeFile,
  realpath,
  mkdtemp,
  symlink,
  utimes,
  mkdir,
  stat,
  rm,
} from 'node:fs/promises'
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { findChangedFiles } from '../../../core/cache/find-changed-files'

vi.mock(import('node:fs/promises'), async importOriginal => {
  let actual = await importOriginal()
  return { ...actual, stat: vi.fn(actual.stat) as never }
})

/**
 * Real path of the temporary directory of the tests.
 */
let root = ''

/**
 * Makes a directory of the temporary directory and sets its times.
 *
 * @param name - Base name of the directory.
 * @param time - Modification time in milliseconds since the epoch.
 * @returns Absolute path of the directory.
 */
async function createDirectory(name: string, time: number): Promise<string> {
  let directory = path.join(root, name)
  await mkdir(directory)
  await utimes(directory, new Date(time), new Date(time))
  return directory
}

describe('findChangedFiles', () => {
  beforeAll(async () => {
    root = await realpath(await mkdtemp(path.join(tmpdir(), 'mootant-chg-')))
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('finds files modified at or after a moment, in chunks', async () => {
    let names = Array.from({ length: 70 }, (_value, index) => `${index}.ts`)
    await Promise.all(
      names.map(async (name, index) => {
        let file = path.join(root, name)
        await writeFile(file, name)
        let time = new Date(index % 2 === 0 ? 1_000_000 : 3_000_000)
        await utimes(file, time, time)
      }),
    )
    let files = names.map(name => path.join(root, name))
    let old = await createDirectory('old', 1_000_000)

    let changed = await findChangedFiles(
      [...files, files[1]!, path.join(old, 'missing.ts')],
      2_000_000,
    )

    expect([...changed].toSorted()).toStrictEqual(
      files.filter((_file, index) => index % 2 === 1).toSorted(),
    )
  })

  it('counts a missing path whose directory, or the nearest one above it that exists, changed at or after the moment', async () => {
    let fresh = await createDirectory('fresh', 3_000_000)
    let stale = await createDirectory('stale', 1_000_000)
    let paths = [
      path.join(fresh, 'removed.ts'),
      path.join(fresh, 'gone/deeper/removed.ts'),
      path.join(stale, 'missing.ts'),
      path.join(stale, 'gone/missing.ts'),
    ]

    let changed = await findChangedFiles(paths, 2_000_000)

    expect([...changed].toSorted()).toStrictEqual(paths.slice(0, 2).toSorted())
  })

  it('counts a path through a link that cannot be followed, at its end, in its middle or along a chain, whatever the time of the directory that holds the link', async () => {
    await createDirectory('targets', 3_000_000)
    let links = path.join(root, 'links')
    let hops = path.join(root, 'hops')
    await Promise.all([mkdir(links), mkdir(hops)])
    await Promise.all([
      symlink('../targets/flag.ts', path.join(links, 'flag.ts')),
      symlink('../gone', path.join(links, 'folder')),
      symlink('../hops/hop.ts', path.join(links, 'chain.ts')),
      symlink('../targets/chained.ts', path.join(hops, 'hop.ts')),
    ])
    let old = new Date(1_000_000)
    await Promise.all([utimes(links, old, old), utimes(hops, old, old)])
    let paths = [
      path.join(links, 'flag.ts'),
      path.join(links, 'folder'),
      path.join(links, 'folder/sub/flag.ts'),
      path.join(links, 'chain.ts'),
    ]

    let changed = await findChangedFiles(paths, 2_000_000)

    expect([...changed].toSorted()).toStrictEqual(paths.toSorted())
  })

  it('does not count a missing file under a link that can be followed to a directory older than the moment', async () => {
    await createDirectory('real-package', 1_000_000)
    let link = path.join(root, 'package')
    await symlink('real-package', link)

    let changed = await findChangedFiles(
      [path.join(link, 'index.d.ts')],
      2_000_000,
    )

    expect(changed).toStrictEqual(new Set())
  })

  it('counts a path as changed when neither it nor any directory above it can be read', async () => {
    let file = path.join(root, 'unreadable.ts')
    vi.mocked(stat).mockRejectedValue(new Error('EIO: i/o error'))
    try {
      await expect(findChangedFiles([file], 2_000_000)).resolves.toStrictEqual(
        new Set([file]),
      )
    } finally {
      vi.mocked(stat).mockReset()
    }
  })
})
