import { writeFile, realpath, mkdtemp, rm } from 'node:fs/promises'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { resolveExport } from '../../../core/files/resolve-export'
import { writePackage } from '../../helpers/write-package'

/**
 * Packages of the tests: name, text of `package.json`, as the order of keys in
 * `exports` decides which file Node.js picks, and the files the package holds.
 */
const PACKAGES: [string, string, string[]][] = [
  ['p-string', '{ "exports": "./main.js" }', ['main.js']],
  [
    'p-sugar',
    `{
      "exports": {
        "types": "./t.d.ts",
        "require": "./require.cjs",
        "import": "./import.js"
      }
    }`,
    ['require.cjs', 'import.js'],
  ],
  [
    'p-array',
    '{ "exports": ["invalid", { "browser": "./b.js" }, null, "./f.js"] }',
    ['b.js', 'f.js'],
  ],
  [
    'p-order',
    `{
      "exports": {
        ".": {
          "types": "./t.d.ts",
          "custom": "./custom.js",
          "node-addons": "./addons.js",
          "default": "./default.js"
        }
      }
    }`,
    ['custom.js', 'addons.js', 'default.js'],
  ],
  [
    'p-nested',
    `{
      "exports": {
        ".": {
          "node": { "production": "./prod.js", "default": "./node.js" },
          "import": "./import.js"
        }
      }
    }`,
    ['prod.js', 'node.js', 'import.js'],
  ],
  [
    'p-fallthrough',
    `{
      "exports": {
        ".": { "node": { "browser": "./b.js" }, "default": "./d.js" }
      }
    }`,
    ['b.js', 'd.js'],
  ],
  [
    'p-sync',
    '{ "exports": { ".": { "module-sync": "./sync.js", "import": "./import.js" } } }',
    ['sync.js', 'import.js'],
  ],
  [
    'p-none',
    `{
      "exports": {
        ".": { "browser": "./b.js" },
        "./x": { "import": null, "default": "./x.js" },
        "./empty": [],
        "./nulls": [null, { "browser": "./b.js" }],
        "./browser": [{ "browser": "./b.js" }]
      }
    }`,
    ['b.js', 'x.js'],
  ],
  [
    'p-patterns',
    `{
      "exports": {
        "./*": "./src/*.js",
        "./features/*.js": "./features/*.js",
        "./features/private/*": null,
        "./lib/*.js": "./lib/*.mjs",
        "./lib/*": "./lib/*",
        "./a*b*c": "./never.js",
        "./ab*ba": "./never.js"
      }
    }`,
    [
      'src/util.js',
      'features/x.js',
      'src/features/private/y.js',
      'lib/a.mjs',
      'lib/a',
      'src/a1b2c.js',
      'src/aba.js',
      'never.js',
    ],
  ],
  [
    'p-reverse',
    '{ "exports": { "./lib/*": "./lib/*", "./lib/*.js": "./lib/*.mjs" } }',
    ['lib/a.js', 'lib/a.mjs'],
  ],
  ['p-main', '{ "main": "lib/entry" }', ['lib/entry.js']],
  ['p-null', '{ "exports": null }', ['index.js']],
  ['p-missing', '{ "exports": { ".": "./missing.js" } }', []],
]

/**
 * Imports with the file Node.js loads for them, relative to `node_modules`.
 */
const RESOLVED = [
  ['p-string', 'p-string/main.js'],
  ['p-sugar', 'p-sugar/import.js'],
  ['p-array', 'p-array/f.js'],
  ['p-order', 'p-order/addons.js'],
  ['p-nested', 'p-nested/node.js'],
  ['p-fallthrough', 'p-fallthrough/d.js'],
  ['p-sync', 'p-sync/sync.js'],
  ['p-patterns/util', 'p-patterns/src/util.js'],
  ['p-patterns/features/x.js', 'p-patterns/features/x.js'],
  ['p-patterns/lib/a.js', 'p-patterns/lib/a.mjs'],
  ['p-patterns/lib/a', 'p-patterns/lib/a'],
  ['p-patterns/a1b2c', 'p-patterns/src/a1b2c.js'],
  ['p-patterns/aba', 'p-patterns/src/aba.js'],
  ['p-reverse/lib/a.js', 'p-reverse/lib/a.mjs'],
  ['p-main', 'p-main/lib/entry.js'],
  ['p-main/lib/entry.js', 'p-main/lib/entry.js'],
  ['p-null', 'p-null/index.js'],
] as const

/**
 * Imports that Node.js refuses or cannot find a file for.
 */
const REFUSED = [
  'p-string/other',
  'p-none',
  'p-none/x',
  'p-none/empty',
  'p-none/nulls',
  'p-none/browser',
  'p-patterns/features/private/y',
  'p-main/lib/entry',
  'p-missing',
] as const

/**
 * Module that prints, for each import given as JSON, the file Node.js resolves
 * it to, or null when it refuses the import or the file is missing.
 */
const PROBE = `import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
let files = {}
for (let specifier of JSON.parse(process.argv[2])) {
  let file = null
  try {
    file = fileURLToPath(import.meta.resolve(specifier))
  } catch {}
  files[specifier] = file !== null && existsSync(file) ? file : null
}
console.log(JSON.stringify(files))
`

/**
 * Temporary directory of the packages, by its real path.
 */
let directory = ''

/**
 * Resolves an import with `resolveExport`.
 *
 * @param specifier - Import of a package of the tests.
 * @returns Real path of the file.
 */
function resolve(specifier: string): string {
  let [name, ...rest] = specifier.split('/')
  return resolveExport(
    path.join(directory, 'node_modules', name!),
    ['.', ...rest].join('/'),
  )
}

describe('resolveExport', () => {
  beforeAll(async () => {
    directory = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-exports-')),
    )
    await Promise.all(
      PACKAGES.map(([name, manifest, files]) =>
        writePackage(
          path.join(directory, 'node_modules', name),
          manifest,
          Object.fromEntries(files.map(file => [file, 'export default 1\n'])),
        ),
      ),
    )
    await writeFile(path.join(directory, 'probe.mjs'), PROBE)
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each(RESOLVED)('resolves %s', (specifier, file) => {
    expect(resolve(specifier)).toBe(path.join(directory, 'node_modules', file))
  })

  it.each(REFUSED)('refuses %s', specifier => {
    expect(() => resolve(specifier)).toThrow(Error)
  })

  it('names the package and the entry its exports leave out', () => {
    let manifest = path.join(directory, 'node_modules/p-none/package.json')

    expect(() => resolve('p-none/x')).toThrow(
      `The exports of ${manifest} leave out ./x.`,
    )
    expect(() => resolve('p-missing')).toThrow('ENOENT')
  })

  it('resolves every import as Node.js does', () => {
    let specifiers = [...RESOLVED.map(([specifier]) => specifier), ...REFUSED]
    let output = execFileSync(
      process.execPath,
      [path.join(directory, 'probe.mjs'), JSON.stringify(specifiers)],
      { env: { ...process.env, NODE_OPTIONS: undefined }, encoding: 'utf8' },
    )

    expect(JSON.parse(output)).toStrictEqual({
      ...Object.fromEntries(
        RESOLVED.map(([specifier, file]) => [
          specifier,
          path.join(directory, 'node_modules', file),
        ]),
      ),
      ...Object.fromEntries(REFUSED.map(specifier => [specifier, null])),
    })
  })
})
