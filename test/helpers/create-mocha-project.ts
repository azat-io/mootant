import { realpath, mkdtemp, symlink, mkdir, cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

/**
 * Copies a Mocha fixture to a temporary directory outside the repository, where
 * only the symlinks made here resolve `mocha`, the loaders that fixtures
 * require (ts-node with `typescript`, `@babel/register` with `@babel/core`),
 * and `tsx`, which Node resolves from the root for `--import=tsx`, so long as
 * the test clears `NODE_PATH`, where pnpm's shims put the hoisted packages of
 * the repository.
 *
 * @param name - Directory of the fixture under `test/fixtures/mocha`.
 * @param major - Major version of Mocha the project gets.
 * @returns Real path of the copy, which the caller removes.
 */
export async function createMochaProject(
  name: string,
  major: 10 | 11 | 12,
): Promise<string> {
  let root = await realpath(
    await mkdtemp(path.join(tmpdir(), 'mootant-mocha-')),
  )
  await cp(path.resolve(import.meta.dirname, '../fixtures/mocha', name), root, {
    recursive: true,
  })
  let manifests = {
    10: import.meta.resolve('mocha-10/package.json'),
    11: import.meta.resolve('mocha-11/package.json'),
    12: import.meta.resolve('mocha/package.json'),
  }
  let loaders = {
    '@babel/register': import.meta.resolve('@babel/register/package.json'),
    '@babel/core': import.meta.resolve('@babel/core/package.json'),
    typescript: import.meta.resolve('typescript/package.json'),
    'ts-node': import.meta.resolve('ts-node/package.json'),
    tsx: import.meta.resolve('tsx/package.json'),
  }
  await mkdir(path.join(root, 'node_modules', '@babel'), { recursive: true })
  await symlink(
    path.dirname(fileURLToPath(manifests[major])),
    path.join(root, 'node_modules', 'mocha'),
  )
  await Promise.all(
    Object.entries(loaders).map(([dependency, manifest]) =>
      symlink(
        path.dirname(fileURLToPath(manifest)),
        path.join(root, 'node_modules', dependency),
      ),
    ),
  )
  return root
}
