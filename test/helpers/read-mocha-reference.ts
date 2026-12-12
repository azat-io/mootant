import { writeFile, readFile, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { MochaAdapterOptions } from '../../adapters/mocha/types/mocha-adapter-options'

/* Cspell:words mocharc */

/**
 * Config files that Mocha 10, 11 or 12 reads from the root of a project.
 */
const CONFIG_FILES = [
  '.mocharc.cjs',
  '.mocharc.js',
  '.mocharc.mjs',
  '.mocharc.yaml',
  '.mocharc.yml',
  '.mocharc.jsonc',
  '.mocharc.json',
]

/**
 * A leading `NAME=value` word of the command, which sets a variable.
 */
const ASSIGNMENT = /^\w+=/u

/**
 * The line of the top-level `spec` key of a YAML config.
 */
const SPEC_KEY = /^spec\s*:/u

/**
 * A line that belongs to the key above it in a YAML config: indented, a list
 * item or empty.
 */
const NESTED_LINE = /^(?:\s|-|$)/u

/**
 * A YAML line that holds no value: blank or a comment.
 */
const EMPTY_LINE = /^\s*(?:#.*)?$/u

/**
 * What plain runs of Mocha on one test file of a project take.
 */
interface MochaReference {
  /**
   * Variables of the command and of the adapter's options, which the runs get
   * over those of the process, with `MOCHA_OPTIONS` without its spec.
   */
  env: Record<string, string>

  /**
   * Mocha's arguments in the command, without their spec.
   */
  args: string[]
}

/**
 * Prepares a copy of a Mocha project for plain runs that each take one test
 * file as their only spec, and reads what those runs take from the project's
 * own files, never from what the adapter read. The command is the adapter's
 * option, else the test script of `package.json`, else `mocha`; its words are
 * split on whitespace. Its leading `NAME=value` words are variables, the next
 * word calls `mocha`, and its arguments lose their positional words and
 * `--spec` with its value, so the other options in it give their values after
 * `=`. `MOCHA_OPTIONS` loses its spec the same way. Every config of the copy
 * loses its `spec`: the `.mocharc.*` files of the root and those that
 * `--config=` names, written anew as JSON without their whole-line `//`
 * comments (`.json`, `.jsonc`), written without the top-level `spec` key and
 * the lines under it, as `{}` when no other line holds a value (`.yaml`,
 * `.yml`), or renamed beside a module that takes their place and gives their
 * options without it (`.js`, `.cjs`, `.mjs`); and the `mocha` key of
 * `package.json` and of the files that `--package=` names.
 *
 * @param root - Root of the copy, changed in place.
 * @param options - Options of the adapter.
 * @returns The arguments and variables of the plain runs.
 * @throws {Error} When the command does not call `mocha`.
 */
export async function readMochaReference(
  root: string,
  options: MochaAdapterOptions,
): Promise<MochaReference> {
  let manifest = JSON.parse(
    await readFile(path.join(root, 'package.json'), 'utf8'),
  ) as { scripts?: Record<string, string>; type?: string }
  let command = options.command ?? manifest.scripts?.['test'] ?? 'mocha'
  let words = command.split(/\s+/u).filter(Boolean)
  let environment: Record<string, string> = {}
  while (ASSIGNMENT.test(words[0] ?? '')) {
    let [name, ...value] = words.shift()!.split('=')
    environment[name!] = value.join('=')
  }
  if (path.basename(words.shift() ?? '') !== 'mocha') {
    throw new Error(
      `The reference runs only a command that calls mocha: ${command}`,
    )
  }
  Object.assign(environment, options.env)
  let kept = removeSpec(words)
  let flags = [...kept]
  let variable = environment['MOCHA_OPTIONS'] ?? process.env['MOCHA_OPTIONS']
  if (variable !== undefined) {
    let variableFlags = removeSpec(variable.split(/\s+/u).filter(Boolean))
    environment['MOCHA_OPTIONS'] = variableFlags.join(' ')
    flags.push(...variableFlags)
  }
  let configs = new Set([
    ...CONFIG_FILES.map(name => path.join(root, name)),
    ...readValues(flags, '--config=', root),
  ])
  let packages = new Set([
    path.join(root, 'package.json'),
    ...readValues(flags, '--package=', root),
  ])
  await Promise.all([
    ...[...configs]
      .filter(file => existsSync(file))
      .map(file => removeConfigSpec(file, manifest.type)),
    ...[...packages].map(removePackageSpec),
  ])
  return { env: environment, args: kept }
}

/**
 * Removes `spec` from a config file of Mocha.
 *
 * @param file - Absolute path of the config file.
 * @param type - `type` of the project's `package.json`, which says whether a
 *   `.js` file is an ES module.
 */
async function removeConfigSpec(
  file: string,
  type: undefined | string,
): Promise<void> {
  let extension = path.extname(file)
  if (['.cjs', '.mjs', '.js'].includes(extension)) {
    let moved = path.join(
      path.dirname(file),
      `${path.basename(file, extension)}.with-spec${extension}`,
    )
    await rename(file, moved)
    let name = JSON.stringify(`./${path.basename(moved)}`)
    await writeFile(
      file,
      extension === '.mjs' || (extension === '.js' && type === 'module') ?
        `import options from ${name}\nlet { spec, ...rest } = options\nexport default rest\n`
      : `let { spec, ...rest } = require(${name})\nmodule.exports = rest\n`,
    )
  } else if (['.yaml', '.yml'].includes(extension)) {
    let lines = (await readFile(file, 'utf8')).split('\n')
    let start = lines.findIndex(line => SPEC_KEY.test(line))
    if (start >= 0) {
      let end = start + 1
      while (end < lines.length && NESTED_LINE.test(lines[end]!)) {
        end += 1
      }
      lines.splice(start, end - start)
      await writeFile(
        file,
        lines.every(line => EMPTY_LINE.test(line)) ? '{}\n' : lines.join('\n'),
      )
    }
  } else {
    let config = JSON.parse(
      (await readFile(file, 'utf8')).replaceAll(/^\s*\/\/.*$/gmu, ''),
    ) as Record<string, unknown>
    delete config['spec']
    await writeFile(file, JSON.stringify(config))
  }
}

/**
 * Leaves out the spec of Mocha's arguments: positional words, and `--spec` with
 * its value.
 *
 * @param words - Mocha's arguments.
 * @returns The other options.
 */
function removeSpec(words: string[]): string[] {
  let kept: string[] = []
  for (let index = 0; index < words.length; index += 1) {
    let word = words[index]!
    if (word === '--spec') {
      index += 1
    } else if (word.startsWith('-') && !word.startsWith('--spec=')) {
      kept.push(word)
    }
  }
  return kept
}

/**
 * Removes `spec` from the `mocha` key of a `package.json`.
 *
 * @param file - Absolute path of the `package.json`.
 */
async function removePackageSpec(file: string): Promise<void> {
  let manifest = JSON.parse(await readFile(file, 'utf8')) as {
    mocha?: Record<string, unknown>
  }
  if (manifest.mocha) {
    delete manifest.mocha['spec']
    await writeFile(file, JSON.stringify(manifest))
  }
}

/**
 * Reads the paths that an option names after `=`.
 *
 * @param flags - Options of Mocha.
 * @param prefix - The option's name with its `=`.
 * @param root - Directory the paths are relative to.
 * @returns Absolute paths.
 */
function readValues(flags: string[], prefix: string, root: string): string[] {
  return flags
    .filter(flag => flag.startsWith(prefix))
    .map(flag => path.resolve(root, flag.slice(prefix.length)))
}
