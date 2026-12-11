import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { collectMochaDependencies } from '../../../adapters/mocha/collect-mocha-dependencies'
import { createMochaEnd } from '../../helpers/create-mocha-end'

/* Cspell:words babelignore */

/**
 * Names of Babel's file-relative config files and ignore file.
 */
const BABEL_NAMES = [
  '.babelignore',
  '.babelrc',
  '.babelrc.cjs',
  '.babelrc.cts',
  '.babelrc.js',
  '.babelrc.json',
  '.babelrc.mjs',
]

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Lists Babel's file-relative names in a directory.
 *
 * @param directory - Absolute path of the directory.
 * @returns Absolute paths.
 */
function listBabelFiles(directory: string): string[] {
  return BABEL_NAMES.map(name => path.join(directory, name))
}

describe('collectMochaDependencies', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("adds Babel's file-relative files in each directory up to the package root of every module outside node_modules when the process loaded @babel/register in its own thread, and none beside a file it only read", async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    await mkdir(path.join(root, 'test'))
    await mkdir(path.join(root, 'src', 'lib'), { recursive: true })
    await writeFile(path.join(root, 'package.json'), '{}')
    await writeFile(path.join(root, 'src', 'package.json'), '{}')
    let babel = path.join(root, 'node_modules/@babel/register')
    await mkdir(babel, { recursive: true })
    await writeFile(path.join(babel, 'package.json'), '{}')
    let register = path.join(babel, 'lib/index.js')
    let file = path.join(root, 'test', 'a.test.js')
    let read = path.join(root, 'test', 'data', 'input.json')
    let input = {
      records: [
        { file: path.join(root, 'src', 'lib', 'a.js'), kind: 'load' as const },
        createMochaEnd({ required: [register], files: [read] }),
      ],
      cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
      preload: path.join(root, 'mootant', 'preload', 'preload.js'),
      reporter: path.join(root, 'work', 'mocha', 'reporter.cjs'),
      tsx: false,
      file,
    }

    expect(collectMochaDependencies(input)).toStrictEqual(
      [
        file,
        register,
        path.join(babel, 'package.json'),
        path.join(babel, 'lib/package.json'),
        path.join(root, 'package.json'),
        path.join(root, 'src', 'lib', 'a.js'),
        path.join(root, 'src', 'lib', 'package.json'),
        path.join(root, 'src', 'package.json'),
        path.join(root, 'test', 'package.json'),
        read,
        ...listBabelFiles(root),
        ...listBabelFiles(path.join(root, 'src')),
        ...listBabelFiles(path.join(root, 'src', 'lib')),
        ...listBabelFiles(path.join(root, 'test')),
      ].toSorted(),
    )
  })

  it('lists nothing for a process whose @babel/register compiled in a worker thread, which its read of the variable that marks that worker shows', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    await writeFile(path.join(root, 'package.json'), '{}')
    let register = path.join(root, 'node_modules/@babel/register/lib/index.js')
    let load = { file: path.join(root, 'b.js'), kind: 'load' as const }
    let input = {
      records: [
        load,
        createMochaEnd({ required: [register], environment: ['*'] }),
      ],
      cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
      preload: path.join(root, 'mootant', 'preload', 'preload.js'),
      reporter: path.join(root, 'work', 'mocha', 'reporter.cjs'),
      file: path.join(root, 'a.test.js'),
      tsx: false,
    }
    let marked = createMochaEnd({
      environment: ['*', '___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___'],
      required: [register],
    })

    expect(collectMochaDependencies(input)).toContain(register)
    expect(
      collectMochaDependencies({ ...input, records: [load, marked] }),
    ).toBeNull()
  })

  it('lists what the shared collection lists when the process did not load @babel/register, and nothing when it did not reach its end', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    await writeFile(path.join(root, 'package.json'), '{}')
    let file = path.join(root, 'a.test.js')
    let input = {
      records: [
        { file: path.join(root, 'b.js'), kind: 'load' as const },
        createMochaEnd(),
      ],
      cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
      preload: path.join(root, 'mootant', 'preload', 'preload.js'),
      reporter: path.join(root, 'work', 'mocha', 'reporter.cjs'),
      tsx: false,
      file,
    }

    expect(collectMochaDependencies(input)).toStrictEqual([
      file,
      path.join(root, 'b.js'),
      path.join(root, 'package.json'),
    ])
    expect(collectMochaDependencies({ ...input, records: [] })).toBeNull()
  })

  it("leaves out mootant's reporter module, loaded or required, and the package.json files of its directory", async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    await writeFile(path.join(root, 'package.json'), '{}')
    let reporter = path.join(root, 'work', 'mocha', 'reporter.cjs')
    let file = path.join(root, 'a.test.js')

    expect(
      collectMochaDependencies({
        records: [
          { kind: 'load' as const, file: reporter },
          createMochaEnd({ required: [reporter, path.join(root, 'b.js')] }),
        ],
        cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
        preload: path.join(root, 'mootant', 'preload', 'preload.js'),
        tsx: false,
        reporter,
        file,
      }),
    ).toStrictEqual([
      file,
      path.join(root, 'b.js'),
      path.join(root, 'package.json'),
    ])
  })
})
