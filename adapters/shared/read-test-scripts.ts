import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { removeRedirects } from './remove-redirects'
import { parseCommand } from './parse-command'
import { ASSIGNMENT } from './assignment'
import { KEPT } from './kept'

/**
 * Names of the scripts a project runs its tests with: `test` and those named
 * like `test:unit`, `test-e2e` or `test_types`.
 */
const TEST_NAME = /^test(?:$|[-:_])/u

/**
 * Package managers that run a script of the package by its name.
 */
const MANAGERS = new Set(['pnpm', 'yarn', 'npm', 'bun'])

/**
 * Tools that run several scripts given by names or `*` patterns.
 */
const RUNNERS = new Set(['npm-run-all', 'run-s', 'run-p'])

/**
 * A word that sets variables for the binary of a command: `NAME=value` or
 * `cross-env`.
 */
const VARIABLE_WORD = /^(?:\w+=|cross-env$)/u

/**
 * Lists the scripts a project runs its tests with, the `test` script first,
 * then the other scripts named like `test:unit`, each with its chain: the words
 * of its simple commands (`parseCommand`), in order, where a command that runs
 * other scripts of the package, as `readTestScripts` finds them, gives way to
 * the chains of those scripts. Each variable that command sets for the package
 * manager or runner, as `NAME=value` or after `cross-env`, comes before the
 * chain of each of those scripts as an `export` of its own, in order: the
 * script inherits the variables, as the shell's child does, so a `$NAME` inside
 * it sees them, and one `export` each keeps the shell's left-to-right reading
 * of the `NAME=value` words before a command. The words after `cross-env` are
 * read the same way, which the shell and cross-env do not: a `$NAME` there
 * takes a value set before it in the command, where the shell expands it first,
 * and a quoted one stays as written, where cross-env expands it. Like any
 * `export` in the chain of a script, they also reach the commands after that
 * chain, where the shell keeps them to the script's own child shell. So a
 * script that only sets variables, with `export` or alone, adds nothing, its
 * command's variables included. A script already being read along the way adds
 * nothing either, so scripts that run each other end. Words carry `KEPT` before
 * each character the shell keeps as written that it would expand otherwise; the
 * commands are never run.
 *
 * @param root - Directory of the project's `package.json`.
 * @returns Name and chain of each test script, with the first script that a
 *   command of the chain passes arguments to, or null; an empty list when the
 *   file is missing, broken or has no scripts.
 */
export async function readTestChains(
  root: string,
): Promise<{ passed: string | null; chain: string[][]; name: string }[]> {
  let scripts = await readScripts(root)
  let names = Object.keys(scripts)
  /**
   * Reads the chain of a script.
   *
   * @param name - Name of the script.
   * @param reading - Names of the scripts whose chains are being read, its own
   *   included.
   * @returns Words of its simple commands, those of the scripts a command runs
   *   in its place, but for scripts that only set variables, and the first
   *   script a command passes arguments to, or null.
   */
  function readChain(
    name: string,
    reading: readonly string[],
  ): { passed: string | null; chain: string[][] } {
    let passed: string | null = null
    let chain = parseCommand(scripts[name]!, KEPT).flatMap(words => {
      let found = findReferences(
        words.map(word => word.replaceAll(KEPT, '')),
        names,
      )
      if (found.names.length === 0) {
        return [words]
      }
      let exports = words
        .slice(0, found.start)
        .filter(word => word !== 'cross-env')
        .map(word => ['export', word])
      return found.names
        .filter(reference => !reading.includes(reference))
        .flatMap(reference => {
          let read = readChain(reference, [...reading, reference])
          passed ??= found.passes ? reference : read.passed
          let runs = read.chain.some(
            command =>
              command[0] !== 'export' &&
              command.some(word => !ASSIGNMENT.test(word)),
          )
          return runs ? [...exports, ...read.chain] : []
        })
    })
    return { passed, chain }
  }
  return listTestNames(names).map(name => ({
    ...readChain(name, [name]),
    name,
  }))
}

/**
 * Lists the commands of the scripts a project runs its tests with: the `test`
 * script first, then the other scripts named like `test:unit`, each followed by
 * the scripts it runs through a package manager (`pnpm run lint`, `npm test`,
 * `yarn unit`, `pnpm run /^test:/`) or through `npm-run-all`, `run-s` and
 * `run-p`, in the order they are found. Every script is listed once, so scripts
 * that run each other end. Commands are split on whitespace and on the shell's
 * `&&`, `||`, `;`, `|` and `&`; they are never run.
 *
 * @param root - Directory of the project's `package.json`.
 * @returns Commands of the test scripts, or an empty list when the file is
 *   missing, broken or has no scripts.
 */
export async function readTestScripts(root: string): Promise<string[]> {
  let scripts = await readScripts(root)
  let names = Object.keys(scripts)
  let queue = listTestNames(names)
  let seen = new Set(queue)
  let commands: string[] = []
  while (queue.length > 0) {
    let command = scripts[queue.shift()!]!
    commands.push(command)
    for (let name of listReferences(command, names)) {
      if (!seen.has(name)) {
        seen.add(name)
        queue.push(name)
      }
    }
  }
  return commands
}

/**
 * Finds the scripts one simple command runs, and what it hands them.
 *
 * @param words - Words of the command, without quotes.
 * @param names - Names of every script of the package.
 * @returns Names of the scripts it runs, in the order of the command; the place
 *   of its binary, after the words that set variables for it; and whether it
 *   passes the scripts arguments: for pnpm, yarn and bun any word after the
 *   script's name, for npm a word after `--` or one after the name that does
 *   not start with `-`, since npm 7 and later keep such flags to themselves,
 *   and for `npm-run-all`, `run-s` and `run-p` a word after `--`; redirects and
 *   their targets do not count, since the shell takes them
 *   (`removeRedirects`).
 */
function findReferences(
  words: readonly string[],
  names: readonly string[],
): { names: string[]; passes: boolean; start: number } {
  let [start = 0, ...rest] = words.flatMap((word, index) =>
    VARIABLE_WORD.test(word) ? [] : [index],
  )
  let tool = words[start]!
  let targets = rest.filter(index => !words[index]!.startsWith('-'))
  let patterns: (RegExp | null)[] = []
  let passes = false
  if (MANAGERS.has(tool)) {
    let target =
      targets[['run-script', 'run'].includes(words[targets[0]!]!) ? 1 : 0]
    if (target !== undefined) {
      let script = words[target]!
      patterns.push(toPattern(script === 't' ? 'test' : script))
      let after = removeRedirects(words.slice(target + 1))
      let end = after.indexOf('--')
      passes =
        tool === 'npm' ?
          (end !== -1 && end < after.length - 1) ||
          after.some(word => !word.startsWith('-'))
        : after.length > 0
    }
  } else if (RUNNERS.has(tool)) {
    for (let target of targets) {
      let source = words[target]!.split('*').map(escape).join('[^:]*')
      patterns.push(new RegExp(`^${source}$`, 'u'))
    }
    let end = words.indexOf('--')
    passes = end !== -1 && removeRedirects(words.slice(end + 1)).length > 0
  }
  return {
    names: patterns.flatMap(pattern =>
      names.filter(name => pattern?.test(name)),
    ),
    passes,
    start,
  }
}

/**
 * Reads the scripts of a project's `package.json`.
 *
 * @param root - Directory of the file.
 * @returns Command of each script by its name; none when the file is missing,
 *   broken or has no scripts.
 */
async function readScripts(root: string): Promise<Record<string, string>> {
  let scripts: Record<string, string> = {}
  try {
    let manifest = JSON.parse(
      await readFile(path.join(root, 'package.json'), 'utf8'),
    ) as { scripts?: Record<string, unknown> }
    let entries = Object.entries(manifest.scripts ?? {})
    for (let [name, command] of entries) {
      if (typeof command === 'string') {
        scripts[name] = command
      }
    }
  } catch {
    return {}
  }
  return scripts
}

/**
 * Finds the scripts a command runs.
 *
 * @param command - Command of a script.
 * @param names - Names of every script of the package.
 * @returns Names of the scripts it runs, in the order of the command.
 */
function listReferences(command: string, names: readonly string[]): string[] {
  return command.split(/&&|\|\||[&;|]/u).flatMap(
    segment =>
      findReferences(
        segment
          .trim()
          .split(/\s+/u)
          .map(word =>
            word.replace(/^(?<quote>["'])(?<text>.*)\k<quote>$/u, '$<text>'),
          ),
        names,
      ).names,
  )
}

/**
 * Turns the script argument of a package manager into a pattern of names: a
 * name, or a regular expression between slashes, as pnpm takes it.
 *
 * @param target - Argument after `run`, or the script name itself.
 * @returns Pattern that matches the names it runs, or null for an invalid
 *   regular expression, which runs nothing.
 */
function toPattern(target: string): RegExp | null {
  if (/^\/.+\/$/u.test(target)) {
    try {
      return new RegExp(target.slice(1, -1), 'u')
    } catch {
      return null
    }
  }
  return new RegExp(`^${escape(target)}$`, 'u')
}

/**
 * Picks the names of the test scripts, the `test` script first.
 *
 * @param names - Names of every script of the package, in its order.
 * @returns Names of the test scripts.
 */
function listTestNames(names: readonly string[]): string[] {
  return names
    .filter(name => TEST_NAME.test(name))
    .toSorted((a, b) => Number(b === 'test') - Number(a === 'test'))
}

/**
 * Escapes the characters of a text that have a meaning in a regular expression.
 *
 * @param text - Text to match literally.
 * @returns Source of a regular expression that matches the text.
 */
function escape(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)
}
