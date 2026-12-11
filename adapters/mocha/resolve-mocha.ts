/* Cspell:words unparse unparser */

import { readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { MochaPackage } from './types/mocha-package'

/**
 * Finds the project's Mocha, as Node resolves it from the root, by the real
 * path of its directory. Yarn Plug'n'Play is refused first, by a `.pnp.cjs` in
 * the root or any directory above it, where a workspace keeps it. Mocha 9 and
 * older are refused by the version of the found `package.json`, and one that
 * cannot be read or has no version counts as no Mocha. The major version names
 * the modules mootant requires: `.js` up to 11, `.cjs` from 12. It also names
 * the unparser of `bin/mocha.js`: `lib/cli/unparse-args.js` from 12, else
 * yargs-unparser, found from `bin/mocha.js` as it requires it.
 *
 * @param root - Project root.
 * @returns Directory, version and modules of Mocha.
 * @throws {Error} When the project runs under Yarn Plug'n'Play, when Mocha is
 *   not installed or its `package.json` gives no version, when it is older than
 *   10, or when Mocha 10 or 11 has no yargs-unparser, without which its
 *   `bin/mocha.js` fails too.
 */
export async function resolveMocha(root: string): Promise<MochaPackage> {
  for (let directory = root; ; directory = path.dirname(directory)) {
    if (existsSync(path.join(directory, '.pnp.cjs'))) {
      throw new Error(
        "mootant does not run Mocha under Yarn Plug'n'Play; set nodeLinker: node-modules in .yarnrc.yml.",
      )
    }
    if (path.dirname(directory) === directory) {
      break
    }
  }
  let directory: string
  let version: string
  let major: number
  try {
    let manifest = createRequire(path.join(root, 'package.json')).resolve(
      'mocha/package.json',
    )
    directory = await realpath(path.dirname(manifest))
    ;({ version } = JSON.parse(
      await readFile(path.join(directory, 'package.json'), 'utf8'),
    ) as { version: string })
    major = Number(version.split('.', 1)[0])
  } catch {
    throw new Error(`Mocha is not installed in ${root}.`)
  }
  if (major < 10) {
    throw new Error(
      `mootant runs Mocha 10 or later, but this project has Mocha ${version}.`,
    )
  }
  let extension = major < 12 ? 'js' : 'cjs'
  return {
    modules: {
      unparse:
        major < 12 ?
          createRequire(path.join(directory, 'bin', 'mocha.js')).resolve(
            'yargs-unparser',
          )
        : path.join(directory, 'lib/cli/unparse-args.js'),
      collectFiles: path.join(directory, `lib/cli/collect-files.${extension}`),
      nodeFlags: path.join(directory, `lib/cli/node-flags.${extension}`),
      options: path.join(directory, `lib/cli/options.${extension}`),
      config: path.join(directory, `lib/cli/config.${extension}`),
      mocha: path.join(directory, `lib/mocha.${extension}`),
    },
    directory,
    version,
  }
}
