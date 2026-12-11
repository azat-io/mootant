import {
  writeFile,
  realpath,
  symlink,
  mkdtemp,
  mkdir,
  rm,
} from 'node:fs/promises'
import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { resolveMocha } from '../../../adapters/mocha/resolve-mocha'

/* Cspell:words unparse unparser */

/**
 * Temporary directory of the current test, which holds the project.
 */
let directory = ''

/**
 * Project root inside the temporary directory.
 */
let root = ''

/**
 * Installs a Mocha of the given version in the project: a `package.json` in a
 * directory outside `node_modules`, which `node_modules/mocha` links to, with
 * an empty yargs-unparser in its own `node_modules`.
 *
 * @param version - Version in its `package.json`.
 * @returns Real path of the installed directory.
 */
async function installMocha(version: string): Promise<string> {
  let target = path.join(directory, 'store', `mocha-${version}`)
  await mkdir(path.join(target, 'node_modules', 'yargs-unparser'), {
    recursive: true,
  })
  await writeFile(
    path.join(target, 'package.json'),
    JSON.stringify({ name: 'mocha', version }),
  )
  await writeFile(
    path.join(target, 'node_modules', 'yargs-unparser', 'index.js'),
    '',
  )
  await mkdir(path.join(root, 'node_modules'), { recursive: true })
  await symlink(target, path.join(root, 'node_modules', 'mocha'))
  return realpath(target)
}

describe('resolveMocha', () => {
  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'mootant-mocha-'))
    root = path.join(directory, 'project')
    await mkdir(root)
    await writeFile(path.join(root, 'package.json'), '{}')
  })

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it.each([
    ['10.8.2', 'js', 'node_modules/yargs-unparser/index.js'],
    ['11.8.0', 'js', 'node_modules/yargs-unparser/index.js'],
    ['12.0.3', 'cjs', 'lib/cli/unparse-args.js'],
  ])(
    'finds Mocha %s by the real path of its directory, with the modules its major names in .%s and the unparser of its bin/mocha.js, %s',
    async (version, extension, unparse) => {
      let installed = await installMocha(version)

      await expect(resolveMocha(root)).resolves.toStrictEqual({
        modules: {
          collectFiles: path.join(
            installed,
            `lib/cli/collect-files.${extension}`,
          ),
          nodeFlags: path.join(installed, `lib/cli/node-flags.${extension}`),
          options: path.join(installed, `lib/cli/options.${extension}`),
          config: path.join(installed, `lib/cli/config.${extension}`),
          mocha: path.join(installed, `lib/mocha.${extension}`),
          unparse: path.join(installed, unparse),
        },
        directory: installed,
        version,
      })
    },
  )

  it('refuses Mocha 9 and older', async () => {
    await installMocha('9.2.2')

    await expect(resolveMocha(root)).rejects.toThrow(
      'mootant runs Mocha 10 or later, but this project has Mocha 9.2.2.',
    )
  })

  it('stops when Mocha is not installed', async () => {
    await expect(resolveMocha(root)).rejects.toThrow(
      `Mocha is not installed in ${root}.`,
    )
  })

  it.each([
    ['cannot be read', '{ broken'],
    ['has no version', '{ "name": "mocha" }'],
  ])(
    'stops as when Mocha is not installed when its package.json %s',
    async (_, text) => {
      let mocha = path.join(root, 'node_modules', 'mocha')
      await mkdir(mocha, { recursive: true })
      await writeFile(path.join(mocha, 'package.json'), text)

      await expect(resolveMocha(root)).rejects.toThrow(
        new Error(`Mocha is not installed in ${root}.`),
      )
    },
  )

  it.each([
    ['in the root', ''],
    ['above the root, as in a workspace', '..'],
  ])(
    "refuses Yarn Plug'n'Play by a .pnp.cjs %s, before looking for Mocha",
    async (_, place) => {
      await writeFile(path.join(root, place, '.pnp.cjs'), '')

      await expect(resolveMocha(root)).rejects.toThrow(
        "mootant does not run Mocha under Yarn Plug'n'Play; set nodeLinker: node-modules in .yarnrc.yml.",
      )
    },
  )
})
