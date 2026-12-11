import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

/**
 * Writes a CommonJS module that requires mootant's preload in the main thread
 * only, for test processes with a legacy loader: Node runs every `--require`
 * module again in the thread of such a loader's hooks, where some versions,
 * such as 22.15 to 22.23 and 24.11, cannot `require()` an ES module, as the
 * preload is. The module takes itself out of Node's `require` cache, so its
 * path, which changes with the work directory, is not among the modules of a
 * test file.
 *
 * @param directory - Work directory of the session.
 * @param preload - Absolute path of mootant's preload.
 * @returns Absolute path of the module.
 */
export function writeMainThreadPreload(
  directory: string,
  preload: string,
): string {
  let file = path.join(directory, 'preload.cjs')
  mkdirSync(directory, { recursive: true })
  writeFileSync(
    file,
    [
      "if (require('node:worker_threads').isMainThread) {",
      `  require(${JSON.stringify(preload)})`,
      '}',
      'delete require.cache[__filename]',
      '',
    ].join('\n'),
  )
  return file
}
