/* Cspell:words bunfig */

import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { findLockfile } from '../../core/cache/find-lockfile'

/**
 * Files of a directory that name the shell of the scripts.
 */
const SHELL_FILES = [
  'pnpm-workspace.yaml',
  'package.json',
  'bunfig.toml',
  '.npmrc',
  '.yarnrc',
]

/**
 * Package managers by the name of their lockfile, Yarn of every version
 * included.
 */
const LOCKFILE_MANAGERS: Record<string, string> = {
  'npm-shrinkwrap.json': 'npm',
  'package-lock.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lockb': 'bun',
  'bun.lock': 'bun',
}

/**
 * Files where npm, Yarn 1 and pnpm read the shell a project sets, and pnpm its
 * emulator, in the order they count; pnpm 11 and later read only
 * `pnpm-workspace.yaml` of them.
 */
const SCRIPT_SHELL_FILES: Record<string, string[]> = {
  pnpm: ['pnpm-workspace.yaml', '.npmrc'],
  yarn: ['.yarnrc', '.npmrc'],
  npm: ['.npmrc'],
}

/**
 * The name and the major version of the package manager in `packageManager`.
 */
const PACKAGE_MANAGER =
  /"packageManager"\s*:\s*"(?<name>bun|npm|pnpm|yarn)@(?<major>\d+)/u

/**
 * The metadata of a `yarn.lock` that Yarn 2 or later wrote.
 */
const YARN_METADATA = /^__metadata:/mu

/**
 * A `script-shell` line of `.npmrc` or `.yarnrc`, or a `scriptShell` line of
 * `pnpm-workspace.yaml`, with its value, maybe quoted, and maybe a comment
 * after it.
 */
const SCRIPT_SHELL =
  /^[\t ]*(?:script-shell[\t ]*=|script-shell(?=[\t ])|scriptShell[\t ]*:)[\t ]*["']?(?<value>[^\s"#';](?:[^\n\r"#';]*[^\s"#';])?)["']?[\t ]*(?:[#;]|$)/mu

/**
 * A `shell-emulator` line of `.npmrc`, or a `shellEmulator` line of
 * `pnpm-workspace.yaml`, set to true, maybe with a comment after it.
 */
const SHELL_EMULATOR =
  /^[\t ]*(?:shell-emulator[\t ]*=|shellEmulator[\t ]*:)[\t ]*true[\t ]*(?:[#;]|$)/mu

/**
 * The `shell` key of the `[run]` table of `bunfig.toml`, before the next table,
 * or a dotted `run.shell`, with its value.
 */
const RUN_SHELL =
  /^[\t ]*(?:\[run\](?:[^\n]|\n(?![\t ]*\[))+?^[\t ]*|run\.)shell[\t ]*=[\t ]*["'](?<value>[^"']*)["']/mu

/**
 * Names the shell that runs the scripts of a project, as its package manager
 * picks it. The manager is the one `packageManager` names in `package.json`,
 * else that of the lockfile (`findLockfile`), Yarn 1 for a `yarn.lock` without
 * `__metadata`, else npm. Yarn 2 and later run every script with Yarn's own
 * shell, named `yarn`, and so does pnpm when `shellEmulator` is true in
 * `pnpm-workspace.yaml` or `shell-emulator` in `.npmrc`. Bun runs them with Bun
 * Shell, named `bun`, when the `run.shell` of the root's `bunfig.toml` is
 * `bun`, and on Windows unless it is `system`. Otherwise npm, Yarn 1 and pnpm
 * run them with the `script-shell` the project sets in `.npmrc`, Yarn 1 in
 * `.yarnrc` first and pnpm as `scriptShell` in `pnpm-workspace.yaml` first,
 * else with the system shell, as Bun does: `sh` on POSIX, where Bun takes bash
 * first, and `cmd.exe` on Windows. From version 11 on, pnpm reads neither
 * setting from `.npmrc`, so `.npmrc` does not count when `packageManager` names
 * such a version or, when it names none, the one that pnpm writes on install in
 * `node_modules/.modules.yaml` of the lockfile's directory does; otherwise it
 * counts, as for pnpm 10. Each file but `bunfig.toml` counts in the root and
 * every directory above it up to that of the lockfile, the closest first; Bun
 * reads the `bunfig.toml` of the root only. Settings of the user, of the
 * environment and of the command line are not read.
 *
 * @param root - Project root.
 * @returns Name of the shell, and the files that name depends on, missing ones
 *   included, so that one that appears changes the cache keys too.
 */
export async function findScriptShell(
  root: string,
): Promise<{ files: string[]; name: string }> {
  let lockfile = findLockfile(root) ?? path.join(root, 'package-lock.json')
  let directories = [root]
  while (path.join(directories.at(-1)!, path.basename(lockfile)) !== lockfile) {
    directories.push(path.dirname(directories.at(-1)!))
  }
  let files = directories.flatMap(directory =>
    SHELL_FILES.map(name => path.join(directory, name)),
  )
  let texts = new Map(
    await Promise.all(
      files.map(async file => [file, await read(file)] as const),
    ),
  )

  /**
   * Finds a setting in the files of the given names, each name in the root and
   * the directories above it, the closest first.
   *
   * @param names - Names of the files, in the order they count.
   * @param pattern - The setting, with its parts as named groups.
   * @returns Groups of the first match, empty when it has none, or undefined
   *   when nothing matches.
   */
  function find(
    names: readonly string[],
    pattern: RegExp,
  ): Record<string, string> | undefined {
    for (let name of names) {
      for (let directory of directories) {
        let match = pattern.exec(texts.get(path.join(directory, name))!)
        if (match !== null) {
          return match.groups ?? {}
        }
      }
    }
    return undefined
  }

  let windows = process.platform === 'win32'
  let system = windows ? 'cmd.exe' : 'sh'
  let declared = find(['package.json'], PACKAGE_MANAGER)
  let manager =
    declared?.['name'] ?? LOCKFILE_MANAGERS[path.basename(lockfile)]!
  let name: string
  if (
    manager === 'yarn' &&
    (declared === undefined ?
      YARN_METADATA.test(await read(lockfile))
    : declared['major'] !== '1')
  ) {
    name = 'yarn'
  } else if (manager === 'bun') {
    let shell = RUN_SHELL.exec(texts.get(path.join(root, 'bunfig.toml'))!)
      ?.groups?.['value']
    name = shell === 'bun' || (windows && shell !== 'system') ? 'bun' : system
  } else {
    let version = declared
    if (manager === 'pnpm' && declared === undefined) {
      let modules = path.join(
        path.dirname(lockfile),
        'node_modules',
        '.modules.yaml',
      )
      files.push(modules)
      version = PACKAGE_MANAGER.exec(await read(modules))?.groups
    }
    let settings =
      manager === 'pnpm' && Number(version?.['major']) >= 11 ?
        ['pnpm-workspace.yaml']
      : SCRIPT_SHELL_FILES[manager]!
    name =
      manager === 'pnpm' && find(settings, SHELL_EMULATOR) !== undefined ?
        'yarn'
      : (find(settings, SCRIPT_SHELL)?.['value'] ?? system)
  }
  return { files, name }
}

/**
 * Reads a text file.
 *
 * @param file - Absolute path.
 * @returns Its text, or an empty string when it cannot be read.
 */
async function read(file: string): Promise<string> {
  try {
    return await readFile(file, 'utf8')
  } catch {
    return ''
  }
}
