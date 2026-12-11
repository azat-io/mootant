import {
  writeFile,
  realpath,
  symlink,
  mkdtemp,
  mkdir,
  rm,
} from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { MochaInspectRecord } from '../../../adapters/mocha/types/mocha-inspect-record'

import { listMochaTestFiles } from '../../../adapters/mocha/list-mocha-test-files'

/* Cspell:words mocharc */

/**
 * Directory of the current test, removed after it.
 */
let directory = ''

/**
 * Makes a project with empty files, reached through a link, beside a file
 * outside it.
 *
 * @param files - Paths of the files from the root.
 * @returns The link to the root and the root's real path.
 */
async function createProject(
  files: string[],
): Promise<{ link: string; real: string }> {
  directory = await realpath(
    await mkdtemp(path.join(tmpdir(), 'mootant-list-')),
  )
  let real = path.join(directory, 'project')
  let link = path.join(directory, 'link')
  await Promise.all(
    [...files, '../outside.js'].map(async file => {
      await mkdir(path.dirname(path.join(real, file)), { recursive: true })
      await writeFile(path.join(real, file), '')
    }),
  )
  await symlink(real, link)
  return { link, real }
}

/**
 * Makes the record of an inspect.
 *
 * @param fields - What differs from a record that found nothing.
 * @param required - `--require` values of the options.
 * @returns A record with no files, unless the fields give them.
 */
function createRecord(
  fields: Partial<MochaInspectRecord>,
  required: string[] = [],
): MochaInspectRecord {
  return {
    options: { require: required, _: [] },
    kind: 'inspect',
    timeouts: true,
    config: null,
    plugins: [],
    child: null,
    files: [],
    setup: [],
    node: [],
    ...fields,
  }
}

describe('listMochaTestFiles', () => {
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('lists the test files, the setup files, the modules required by path inside the root and a JS rc file, by real path, sorted and once', async () => {
    let { link, real } = await createProject([
      '.mocharc.cjs',
      'test/a.test.js',
      'setup.js',
      'hook.js',
      'helpers/index.js',
      'node_modules/chai/index.js',
    ])

    await expect(
      listMochaTestFiles(
        {
          inspect: createRecord(
            {
              setup: [path.join(link, 'setup'), path.join(link, 'missing.js')],
              files: [path.join(link, 'test/a.test.js')],
              config: path.join(link, '.mocharc.cjs'),
            },
            [
              './hook',
              'helpers',
              'chai',
              '../outside.js',
              './test/a.test.js',
              './missing.js',
            ],
          ),
          context: {
            workDirectory: '',
            concurrency: null,
            root: link,
            files: [],
          },
        },
        [],
      ),
    ).resolves.toStrictEqual([
      path.join(real, '.mocharc.cjs'),
      path.join(real, 'helpers/index.js'),
      path.join(real, 'hook.js'),
      path.join(real, 'setup.js'),
      path.join(real, 'test/a.test.js'),
    ])
  })

  it.each(['.mocharc.yml', '.mocharc.json', null])(
    'leaves out an rc file Mocha does not run as code, with no module to require: %s',
    async config => {
      let { link, real } = await createProject([
        '.mocharc.yml',
        '.mocharc.json',
        'test/a.test.js',
      ])

      await expect(
        listMochaTestFiles(
          {
            inspect: createRecord({
              config: config === null ? null : path.join(link, config),
              files: [path.join(link, 'test/a.test.js')],
              options: { _: [] },
            }),
            context: {
              workDirectory: '',
              concurrency: null,
              root: link,
              files: [],
            },
          },
          [],
        ),
      ).resolves.toStrictEqual([path.join(real, 'test/a.test.js')])
    },
  )

  it('lists the modules that Node flags load by path inside the root, by the file require finds and its real path, and not those of a package, outside the root or missing', async () => {
    let { link, real } = await createProject([
      'src/boot.mjs',
      'src/hook.cjs',
      'test/setup.js',
      'loader.mjs',
    ])

    await expect(
      listMochaTestFiles(
        {
          context: {
            workDirectory: '',
            concurrency: null,
            root: link,
            files: [],
          },
          inspect: createRecord({}),
        },
        [
          '--require',
          './src/hook.cjs',
          '--import',
          './src/boot.mjs',
          '--require=./test/setup',
          `--experimental-loader=${pathToFileURL(path.join(link, 'loader.mjs')).href}`,
          '--import',
          'tsx',
          '-r',
          '../outside.js',
          '--require',
          './missing.cjs',
          '--expose-gc',
        ],
      ),
    ).resolves.toStrictEqual([
      path.join(real, 'loader.mjs'),
      path.join(real, 'src/boot.mjs'),
      path.join(real, 'src/hook.cjs'),
      path.join(real, 'test/setup.js'),
    ])
  })

  it('lists the files that the inspect found Mocha requires for the ui and the reporter by their real paths', async () => {
    let { link, real } = await createProject([
      'src/ui.cjs',
      'reporters/custom.js',
    ])

    await expect(
      listMochaTestFiles(
        {
          inspect: createRecord({
            plugins: [
              path.join(link, 'src/ui.cjs'),
              path.join(link, 'reporters/custom.js'),
            ],
            options: { reporter: 'spec', ui: 'bdd', _: [] },
          }),
          context: {
            workDirectory: '',
            concurrency: null,
            root: link,
            files: [],
          },
        },
        [],
      ),
    ).resolves.toStrictEqual([
      path.join(real, 'reporters/custom.js'),
      path.join(real, 'src/ui.cjs'),
    ])
  })

  it('leaves out the file that Mocha requires for the ui or the reporter outside the root, and reads no path of the options itself', async () => {
    let { link } = await createProject(['src/ui.cjs'])

    await expect(
      listMochaTestFiles(
        {
          inspect: createRecord({
            options: { reporter: '../outside.js', ui: './src/ui.cjs', _: [] },
            plugins: [path.join(link, '../outside.js')],
          }),
          context: {
            workDirectory: '',
            concurrency: null,
            root: link,
            files: [],
          },
        },
        [],
      ),
    ).resolves.toStrictEqual([])
  })
})
