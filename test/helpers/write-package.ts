import { writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

/**
 * Writes a package for a test: its `package.json` and its files.
 *
 * @param directory - Directory of the package, created when missing.
 * @param manifest - Fields of its `package.json`, or the text of the file when
 *   the order of keys matters.
 * @param files - Contents of its files by path in the package.
 */
export async function writePackage(
  directory: string,
  manifest: Record<string, unknown> | string,
  files: Record<string, string> = {},
): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(
    path.join(directory, 'package.json'),
    typeof manifest === 'string' ? manifest : JSON.stringify(manifest),
  )
  await Promise.all(
    Object.entries(files).map(async ([file, content]) => {
      await mkdir(path.dirname(path.join(directory, file)), {
        recursive: true,
      })
      await writeFile(path.join(directory, file), content)
    }),
  )
}
