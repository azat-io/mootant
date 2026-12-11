import type { MochaCommand } from './types/mocha-command'

import { readCommandPrefix } from '../shared/read-command-prefix'
import { removeShellWords } from '../shared/remove-shell-words'
import { readTestChains } from '../shared/read-test-scripts'
import { createWarning } from '../shared/create-warning'
import { parseCommand } from '../shared/parse-command'
import { ASSIGNMENT } from '../shared/assignment'
import { readMochaCall } from './read-mocha-call'
import { expandGlob } from './expand-glob'
import { KEPT } from '../shared/kept'

/**
 * A `$(` or a backtick that starts a command substitution, unless `KEPT` comes
 * before it, or a `<(` or `>(` that starts a word, a process substitution under
 * bash; quotes leave no mark on `<` and `>`.
 */
const SUBSTITUTION = /(?<!\0)(?:\$\(|`|^[<>]\()/u

/**
 * A shell that leaves globs to Mocha, which globs `**` at any depth: Yarn's
 * shell and Bun Shell, which expand a glob at any depth, and cmd.exe, which
 * hands it over as written.
 */
const GLOBBING_SHELL = /^(?:bun|yarn)$|(?:^|[/\\])cmd(?:\.exe)?$/iu

/**
 * Finds the command a project runs Mocha with: the given command, else the
 * first test script, in the order of `readTestChains`, whose chain runs Mocha,
 * else plain `mocha`, with a warning when there is a test script, since then
 * none of them runs Mocha in a way that can be read. That command may hold one
 * Mocha call and nothing else but `export` without options, and Mocha's words
 * of the call no command or process substitution, and the chosen test script
 * passes no arguments to the scripts it runs, since package managers hand them
 * on by rules of their own. A Mocha call is one as `readMochaCall` reads it,
 * the detection's reading too: never `node` with `--test`, and the coverage
 * tools nyc, c8 and istanbul left out with their own words and a warning.
 * Mocha's words lose redirects with their targets and, with a warning, words
 * that are only a variable (`removeShellWords`). Their globs read as the shell
 * that runs the scripts hands them over, those of the command option too:
 * Yarn's shell, Bun Shell and cmd.exe leave them to Mocha, and any other shell
 * expands them against the root as `/bin/sh` does (`expandGlob`).
 *
 * @param root - Project root, with the `package.json` of the scripts.
 * @param command - Test command the options give, or undefined to read the
 *   scripts.
 * @param shell - Name of the shell that runs the scripts (`findScriptShell`).
 * @returns Variables, Node flags, the binary and Mocha's arguments of the
 *   command.
 * @throws {Error} When the command or the chosen test script runs anything
 *   besides one Mocha call, or runs ts-mocha, or when the chosen test script
 *   passes arguments to another script.
 */
export async function findMochaCommand(
  root: string,
  command: undefined | string,
  shell: string,
): Promise<MochaCommand> {
  if (command !== undefined) {
    let { calls, other } = readChain(parseCommand(command, KEPT))
    let [call, ...more] = calls
    if (call === undefined || other !== undefined || more.length > 0) {
      throw new Error(
        `The command option of the mocha adapter must run Mocha and nothing else: ${command}.`,
      )
    }
    return expandArguments(call, root, shell)
  }
  let scripts = await readTestChains(root)
  for (let { passed, chain, name } of scripts) {
    let { calls, other } = readChain(chain)
    let [call, ...more] = calls
    if (call === undefined) {
      continue
    }
    if (passed !== null) {
      throw new Error(
        `The test script ${name} of ${root} passes arguments to the script ${passed}; set the mocha adapter's command option to the Mocha command.`,
      )
    }
    if (more.length > 0) {
      throw new Error(
        `The test script ${name} of ${root} runs Mocha ${calls.length} times; set the mocha adapter's command option to the Mocha command to mutate against.`,
      )
    }
    if (other !== undefined) {
      throw new Error(
        `The test script ${name} of ${root} runs ${other} besides Mocha; set the mocha adapter's command option to the Mocha command alone.`,
      )
    }
    return expandArguments(call, root, shell)
  }
  return {
    diagnostics:
      scripts.length > 0 ?
        [
          createWarning(
            "mootant cannot read how the test scripts run Mocha, so it runs plain mocha; set the mocha adapter's command option to the Mocha command.",
          ),
        ]
      : [],
    binary: 'mocha',
    nodeFlags: [],
    args: [],
    env: {},
  }
}

/**
 * Reads the commands of a chain: each `export` hands the commands after it its
 * `NAME=value` words, and the others are Mocha calls (`readMochaCall`) or not.
 *
 * @param chain - Words of the simple commands, in order, with what they keep
 *   marked.
 * @returns The Mocha calls, their arguments still marked, and the first word
 *   besides them that stops a start: what another command runs, `NAME=` of a
 *   variable set alone, which the shell hands on only under an exported name,
 *   `export` with its option, or a command or process substitution among
 *   Mocha's words; undefined when there is none.
 */
function readChain(chain: readonly (readonly string[])[]): {
  other: undefined | string
  calls: MochaCommand[]
} {
  let exported: string[][] = []
  let calls: MochaCommand[] = []
  let other: undefined | string
  for (let words of chain) {
    if (words[0] === 'export') {
      let option = words.find(word => word.startsWith('-'))
      if (option !== undefined) {
        other ??= `export ${option.replaceAll(KEPT, '')}`
      }
      exported.push(words.slice(1).filter(word => word.includes('=')))
      continue
    }
    let call = readMochaCall(words, exported)
    if (call === null) {
      other ??= (
        readCommandPrefix(words)?.name ??
        words.find(word => !ASSIGNMENT.test(word)) ??
        ASSIGNMENT.exec(words[0]!)![0]
      ).replaceAll(KEPT, '')
    } else {
      calls.push(call)
      other ??= call.args
        .find(word => SUBSTITUTION.test(word))
        ?.replaceAll(KEPT, '')
    }
  }
  return { calls, other }
}

/**
 * Gives a Mocha call its arguments as the shell hands them to Mocha: globs
 * expanded (`expandGlob`) unless the shell leaves them to Mocha, then redirects
 * and words that are only a variable left out (`removeShellWords`).
 *
 * @param call - Mocha call with Mocha's words still marked.
 * @param root - Directory the command runs in.
 * @param shell - Name of the shell that runs the scripts.
 * @returns The command with Mocha's arguments.
 */
async function expandArguments(
  call: MochaCommand,
  root: string,
  shell: string,
): Promise<MochaCommand> {
  let words =
    GLOBBING_SHELL.test(shell) ?
      call.args
    : (await Promise.all(call.args.map(word => expandGlob(word, root)))).flat()
  let removed = removeShellWords(words)
  return {
    ...call,
    diagnostics: [...call.diagnostics, ...removed.diagnostics],
    args: removed.rest,
  }
}
