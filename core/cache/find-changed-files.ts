import { lstat, stat } from 'node:fs/promises'
import path from 'node:path'

import { runInChunks } from './run-in-chunks'

/**
 * Most files checked at once, so a large project does not run out of file
 * descriptors.
 */
const CHUNK_SIZE = 64

/**
 * Finds the files modified at or after a moment, such as files edited while a
 * run went on. A missing path counts by the time of the nearest directory above
 * it that exists, since creating, removing or renaming a file sets the time of
 * its directory, so a file removed during a run counts as changed. A path
 * through a link that cannot be followed counts as changed too, since the
 * link's target may have been removed in another directory.
 *
 * @param paths - Absolute paths, duplicates allowed.
 * @param since - Moment in milliseconds since the epoch.
 * @returns Paths whose modification time, or that of the nearest directory
 *   above a missing one, is at or after `since`, and missing paths with no
 *   readable directory above them or through a link that cannot be followed.
 */
export async function findChangedFiles(
  paths: Iterable<string>,
  since: number,
): Promise<Set<string>> {
  let changed = new Set<string>()
  await runInChunks([...new Set(paths)], CHUNK_SIZE, async file => {
    if ((await getModifiedTime(file)) >= since) {
      changed.add(file)
    }
  })
  return changed
}

/**
 * Reads the modification time of a path, or of the nearest directory above it
 * that exists when it is missing.
 *
 * @param file - Absolute path.
 * @returns Time in milliseconds since the epoch, or infinity when neither the
 *   path nor any directory above it can be read, or when the path leads through
 *   a link that cannot be followed.
 */
async function getModifiedTime(file: string): Promise<number> {
  try {
    return (await stat(file)).mtimeMs
  } catch {
    let parent = path.dirname(file)
    return parent === file || (await isLink(file)) ?
        Number.POSITIVE_INFINITY
      : getModifiedTime(parent)
  }
}

/**
 * Tells whether a path is a symbolic link, wherever it leads.
 *
 * @param file - Absolute path.
 * @returns Whether it is one; false when the path cannot be read.
 */
async function isLink(file: string): Promise<boolean> {
  try {
    return (await lstat(file)).isSymbolicLink()
  } catch {
    return false
  }
}
