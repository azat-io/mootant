import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expandGlob } from '../../../adapters/mocha/expand-glob'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Creates empty files in the project, with their directories.
 *
 * @param files - Paths relative to the root.
 */
async function createFiles(files: string[]): Promise<void> {
  await Promise.all(
    files.map(async file => {
      await mkdir(path.dirname(path.join(root, file)), { recursive: true })
      await writeFile(path.join(root, file), '')
    }),
  )
}

describe('expandGlob', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-glob-'))
    await createFiles([
      'test/b.spec.js',
      'test/a.spec.js',
      'test/c.js',
      'test/.d.spec.js',
      'test/sub/e.spec.js',
      'test/sub/index.js',
      'test/sub/deep/f.spec.js',
      'test/other/g.spec.js',
    ])
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('keeps a word that holds nothing to match, marks included', async () => {
    await expect(expandGlob('test/a.spec.js', root)).resolves.toStrictEqual([
      'test/a.spec.js',
    ])
    await expect(expandGlob(`test/${KEPT}*.js`, root)).resolves.toStrictEqual([
      `test/${KEPT}*.js`,
    ])
  })

  it('matches the names of a directory, sorted, without those that start with a dot', async () => {
    await expect(expandGlob('test/*.spec.js', root)).resolves.toStrictEqual([
      'test/a.spec.js',
      'test/b.spec.js',
    ])
    await expect(expandGlob('test/?.js', root)).resolves.toStrictEqual([
      'test/c.js',
    ])
    await expect(expandGlob('test/[ab].spec.js', root)).resolves.toStrictEqual([
      'test/a.spec.js',
      'test/b.spec.js',
    ])
  })

  it('reads ** as * within one part of the path', async () => {
    await expect(expandGlob('test/**/*.spec.js', root)).resolves.toStrictEqual([
      'test/other/g.spec.js',
      'test/sub/e.spec.js',
    ])
  })

  it('matches names that start with a dot only for a part that starts with one', async () => {
    await expect(expandGlob('test/.*.js', root)).resolves.toStrictEqual([
      'test/.d.spec.js',
    ])
  })

  it('keeps the parts that hold nothing to match as written, and starts a relative word at the root', async () => {
    await createFiles(['$dir/y.js'])

    await expect(expandGlob('./test/*.spec.js', root)).resolves.toStrictEqual([
      './test/a.spec.js',
      './test/b.spec.js',
    ])
    await expect(
      expandGlob(`${root}/test/*.spec.js`, root),
    ).resolves.toStrictEqual([
      `${root}/test/a.spec.js`,
      `${root}/test/b.spec.js`,
    ])
    await expect(expandGlob(`${KEPT}$dir/*.js`, root)).resolves.toStrictEqual([
      '$dir/y.js',
    ])
  })

  it('gives only paths that exist when the last part holds nothing to match, and only directories for a slash at the end', async () => {
    await expect(expandGlob('test/*/index.js', root)).resolves.toStrictEqual([
      'test/sub/index.js',
    ])
    await expect(expandGlob('test/*/', root)).resolves.toStrictEqual([
      'test/other/',
      'test/sub/',
    ])
  })

  it.each([
    'missing/*.js',
    'test/*.ts',
    'test/a.spec.js/*',
    'test/*/missing.js',
    `test/[a${KEPT}*.js`,
  ])('keeps %j, which matches nothing, as written', async word => {
    await expect(expandGlob(word, root)).resolves.toStrictEqual([word])
  })

  it('matches braces and what the shell keeps as written as text', async () => {
    await createFiles([
      'lit/x.{js,ts}',
      'lit/[a]1.js',
      'lit/$x1.js',
      'lit/a1.js',
    ])

    await expect(expandGlob('lit/*.{js,ts}', root)).resolves.toStrictEqual([
      'lit/x.{js,ts}',
    ])
    await expect(expandGlob(`lit/${KEPT}[a]*.js`, root)).resolves.toStrictEqual(
      ['lit/[a]1.js'],
    )
    await expect(expandGlob(`lit/${KEPT}$x*.js`, root)).resolves.toStrictEqual([
      'lit/$x1.js',
    ])
  })

  it('sorts by code units', async () => {
    await createFiles(['sort/a.js', 'sort/_.js', 'sort/B.js'])

    await expect(expandGlob('sort/*.js', root)).resolves.toStrictEqual([
      'sort/B.js',
      'sort/_.js',
      'sort/a.js',
    ])
  })
})
