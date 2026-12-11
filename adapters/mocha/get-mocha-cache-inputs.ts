/* Cspell:words mocharc */

import path from 'node:path'

import type { MochaInspectRecord } from './types/mocha-inspect-record'
import type { CacheInputs } from '../../types/adapter/cache-inputs'

import { getProcessCacheInputs } from '../shared/get-process-cache-inputs'
import { TRANSFORM_CONFIG_NAMES } from '../shared/transform-config-names'
import { listTsconfigFiles } from '../shared/list-tsconfig-files'
import { compareCodeUnits } from '../../core/compare-code-units'
import { readNodeOptions } from '../shared/read-node-options'
import { listFlagValues } from '../shared/list-flag-values'
import { listSetupFiles } from '../shared/list-setup-files'
import { NODE_FILE_FLAGS } from '../shared/node-file-flags'
import { replaceRoot } from '../shared/replace-root'

/**
 * Names of the rc files Mocha looks for in the directory it runs in.
 */
const RC_NAMES = [
  '.mocharc.cjs',
  '.mocharc.js',
  '.mocharc.mjs',
  '.mocharc.yaml',
  '.mocharc.yml',
  '.mocharc.jsonc',
  '.mocharc.json',
]

/**
 * Flags of Mocha whose value is a file it reads its options from, but the rc
 * file, which the inspect found.
 */
const MOCHA_FILE_FLAGS = new Set(['--package'])

/**
 * Options that change no verdict, since mootant puts its own reporter in, runs
 * each unit alone and once, and sets bail itself, under either spelling of a
 * name.
 */
const LEFT_OUT = /^(?:bail|jobs|parallel|reporter.*|watch.*)$/u

/**
 * Lists what every verdict of a Mocha session depends on beyond the
 * dependencies of each test file. Files: the root `package.json`; those that
 * name the shell of the scripts (`findScriptShell`), which decides how Mocha's
 * globs read, missing ones too; the rc file the inspect found, wherever it is,
 * and every rc name in the root, missing ones too; the file of `--package` in
 * the command; the `--file` paths, and for each `--require` both paths Mocha
 * checks before it takes the value as a path; what Node reads for the units'
 * Node flags and `NODE_OPTIONS` before any module loads or in a thread of its
 * own: `node.config.json` in the root, the files of `--env-file`,
 * `--env-file-if-exists`, `--experimental-config-file` and `--config-file`, and
 * the modules that loader flags name by path or `file:` URL (`listSetupFiles`),
 * since the hooks of `--loader` run off the main thread; when tsx compiles, the
 * `tsconfig.json` files of the root (`listTsconfigFiles`), which tsx's hooks
 * read off the main thread; and when a unit of the dry runs loaded
 * `@babel/register`, the files of Babel, swc and Browserslist in the root and
 * in every directory above it, with `package.json` there, for Babel's root mode
 * `upward` and Browserslist's search, which go up from the root. Settings, with
 * the root in their strings replaced so that a moved project keeps them
 * (`replaceRoot`): the options the inspect merged without those that change no
 * verdict, `MOCHA_OPTIONS`, the hashes of `FORCE_COLOR` and `MOCHA_COLORS`,
 * which the units leave out of what they read, the hash of `BABEL_ENV` when
 * `@babel/register` loaded, the units' Node flags, the variables the command
 * and the options set, the names of those set or removed before `bin/mocha.js`
 * spawns its child, sorted, each with its hash or null when removed, since the
 * units start with them whether any code reads them in the main thread or not,
 * the version of Mocha, and what every session whose test processes run on Node
 * depends on (`getProcessCacheInputs`), `NODE_ENV` among it.
 *
 * @param input - What the units run with.
 * @param input.shellFiles - Files that name the shell of the scripts, missing
 *   ones included.
 * @param input.inspect - What the inspect read of the run.
 * @param input.set - Variables the command and the options set.
 * @param input.nodeFlags - Node flags of the units, without the preload.
 * @param input.args - Mocha's arguments in the command.
 * @param input.env - Environment variables of the units.
 * @param input.version - Version of Node, such as `v22.12.0`.
 * @param input.mocha - Version of Mocha.
 * @param input.babel - Whether a unit of the dry runs loaded `@babel/register`.
 * @param input.root - Project root.
 * @param input.tsx - Whether the units load tsx.
 * @returns Files, settings and environment hashes for the cache key.
 */
export function getMochaCacheInputs(input: {
  shellFiles: readonly string[]
  nodeFlags: readonly string[]
  set: Record<string, string>
  inspect: MochaInspectRecord
  args: readonly string[]
  env: NodeJS.ProcessEnv
  version: string
  babel: boolean
  mocha: string
  root: string
  tsx: boolean
}): CacheInputs {
  let { inspect, root } = input
  let flags = [
    ...readNodeOptions(input.env['NODE_OPTIONS'] ?? ''),
    ...input.nodeFlags,
  ]
  let files = new Set([
    ...RC_NAMES.map(name => path.join(root, name)),
    path.join(root, 'node.config.json'),
    ...listSetupFiles(root, flags),
    path.join(root, 'package.json'),
    ...input.shellFiles,
    ...inspect.setup,
  ])
  if (inspect.config !== null) {
    files.add(inspect.config)
  }
  for (let target of [
    ...listFlagValues(input.args, MOCHA_FILE_FLAGS),
    ...listFlagValues(flags, NODE_FILE_FLAGS),
  ]) {
    files.add(path.resolve(root, target))
  }
  let requests = inspect.options.require
  if (requests !== undefined) {
    for (let request of requests) {
      files.add(path.resolve(root, request))
      files.add(path.resolve(root, `${request}.js`))
    }
  }
  if (input.tsx) {
    let tsconfigs = listTsconfigFiles(root, new Map())
    for (let file of tsconfigs) {
      files.add(file)
    }
  }
  if (input.babel) {
    for (let directory of listUpward(root)) {
      for (let name of [...TRANSFORM_CONFIG_NAMES, 'package.json']) {
        files.add(path.join(directory, name))
      }
    }
  }
  let node = getProcessCacheInputs(input.env, input.version)
  let hashes = node.environment['']!
  return {
    settings: replaceRoot(
      {
        ...node.settings,
        options: Object.fromEntries(
          Object.entries(inspect.options).filter(
            ([name]) => !LEFT_OUT.test(name),
          ),
        ),
        childEnv: Object.keys(inspect.child?.env ?? {})
          .toSorted(compareCodeUnits)
          .map(name => [name, hashes[name] ?? null]),
        babelEnv: input.babel ? (hashes['BABEL_ENV'] ?? null) : null,
        mochaOptions: input.env['MOCHA_OPTIONS'] ?? null,
        mochaColors: hashes['MOCHA_COLORS'] ?? null,
        forceColor: hashes['FORCE_COLOR'] ?? null,
        nodeFlags: input.nodeFlags,
        mocha: input.mocha,
        env: input.set,
      },
      root,
    ),
    files: [...files].toSorted(compareCodeUnits),
    environment: node.environment,
  }
}

/**
 * Lists a directory and every directory above it.
 *
 * @param directory - Absolute path of the directory.
 * @returns The directory first, the root of the file system last.
 */
function listUpward(directory: string): string[] {
  let directories = [directory]
  let parent = path.dirname(directory)
  while (parent !== directories.at(-1)) {
    directories.push(parent)
    parent = path.dirname(parent)
  }
  return directories
}
