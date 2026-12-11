import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { collectNodeDependencies } from '../../../adapters/shared/collect-node-dependencies'

/**
 * Temporary project of the current test.
 */
let root = ''

describe('collectNodeDependencies', () => {
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists modules, reads and the files that decide formats, installed packages too', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    await mkdir(path.join(root, 'src'))
    await writeFile(path.join(root, 'package.json'), '{}')
    await writeFile(path.join(root, 'tsconfig.json'), '{}')
    let file = path.join(root, 'a.test.js')
    let input = {
      records: [
        { file: path.join(root, 'src', 'b.js'), kind: 'load' as const },
        {
          file: path.join(root, 'node_modules', 'x', 'i.js'),
          kind: 'load' as const,
        },
        {
          file: path.join(root, 'mootant', 'preload', 'reporter.js'),
          kind: 'load' as const,
        },
        {
          required: [path.join(root, 'src', 'c.cjs'), 'node:fs'],
          files: [path.join(root, 'data.txt'), 'relative.txt'],
          kind: 'end' as const,
          environment: [],
          modified: [],
        },
      ],
      cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
      preload: path.join(root, 'mootant', 'preload', 'preload.js'),
      tsx: false,
      file,
    }

    expect(collectNodeDependencies(input)).toStrictEqual([
      path.join(root, 'a.test.js'),
      path.join(root, 'data.txt'),
      path.join(root, 'node_modules', 'package.json'),
      path.join(root, 'node_modules', 'x', 'i.js'),
      path.join(root, 'node_modules', 'x', 'package.json'),
      path.join(root, 'package.json'),
      path.join(root, 'src', 'b.js'),
      path.join(root, 'src', 'c.cjs'),
      path.join(root, 'src', 'package.json'),
    ])
    expect(collectNodeDependencies({ ...input, tsx: true })).toContain(
      path.join(root, 'tsconfig.json'),
    )
    expect(collectNodeDependencies({ ...input, tsx: true })).not.toContain(
      path.join(root, 'node_modules', 'x', 'tsconfig.json'),
    )
    expect(collectNodeDependencies({ ...input, records: [] })).toBeNull()
  })

  it('lists nothing for a process whose @babel/register compiled in a worker thread, which its read of the variable that marks that worker shows', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    let end = {
      environment: ['*', '___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___'],
      kind: 'end' as const,
      modified: [],
      required: [],
      files: [],
    }

    expect(
      collectNodeDependencies({
        cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
        preload: path.join(root, 'mootant', 'preload', 'preload.js'),
        file: path.join(root, 'a.test.js'),
        records: [end],
        tsx: false,
      }),
    ).toBeNull()
  })

  it('keeps one copy of each path it lists in a run, the first one', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    let file = path.join(root, 'a.test.js')
    let text = JSON.stringify([
      { file: path.join(root, 'b.js'), kind: 'load' },
      { environment: [], modified: [], required: [], kind: 'end', files: [] },
    ])
    let cache = {
      paths: new Map<string, string>(),
      tsconfigs: new Map(),
      packages: new Map(),
    }
    let input = {
      preload: path.join(root, 'mootant', 'preload', 'preload.js'),
      tsx: false,
      cache,
      file,
    }

    let first = collectNodeDependencies({
      records: JSON.parse(text) as { kind: string }[],
      ...input,
    })
    let copies = [...cache.paths]
    let second = collectNodeDependencies({
      records: JSON.parse(text) as { kind: string }[],
      ...input,
    })

    expect(second).toStrictEqual(first)
    expect(copies).toStrictEqual(first!.map(found => [found, found]))
    expect([...cache.paths]).toStrictEqual(copies)
  })

  it('lists the manifest of the package of a module that a nested package.json gives its format', async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-deps-')))
    let esm = path.join(root, 'node_modules', '@s', 'p', 'dist', 'esm')
    await mkdir(esm, { recursive: true })
    await writeFile(path.join(esm, 'package.json'), '{ "type": "module" }')
    await writeFile(path.join(root, 'package.json'), '{}')
    let file = path.join(root, 'a.test.js')

    expect(
      collectNodeDependencies({
        records: [
          { file: path.join(esm, 'm.js'), kind: 'load' },
          {
            environment: [],
            modified: [],
            required: [],
            kind: 'end',
            files: [],
          },
        ],
        cache: { tsconfigs: new Map(), packages: new Map(), paths: new Map() },
        preload: path.join(root, 'mootant', 'preload', 'preload.js'),
        tsx: false,
        file,
      }),
    ).toStrictEqual([
      file,
      path.join(esm, 'm.js'),
      path.join(esm, 'package.json'),
      path.join(root, 'node_modules', '@s', 'p', 'package.json'),
      path.join(root, 'package.json'),
    ])
  })
})
