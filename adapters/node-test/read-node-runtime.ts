import type { ExecFileException } from 'node:child_process'

import { writeFileSync, readFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import path from 'node:path'

import { readNodeOptions } from '../shared/read-node-options'
import { listFlagValues } from '../shared/list-flag-values'
import { LOADER_FLAGS } from '../shared/loader-flags'

/**
 * Script that writes to the file its argument names the version of Node and
 * whether it strips TypeScript types without flags.
 */
const RUNTIME_PROBE =
  'require("fs").writeFileSync(process.argv[1], JSON.stringify([process.version, typeof process.features.typescript === "string"]))'

/**
 * Script that writes to the file its second argument names whether Node
 * compiles CommonJS modules through `Module.prototype._compile` once a
 * synchronous module hook is registered: it patches `_compile`, registers a
 * `load` hook that changes nothing and imports the empty CommonJS file its
 * first argument names, by its real path, which is the one `_compile` gets.
 * Without `registerHooks` the test processes register no synchronous hook, so
 * `_compile` sees every CommonJS module and nothing is imported. A failed
 * import ends the script with an error.
 */
const COMPILE_PROBE = `
let api = require('module')
let fs = require('fs')
let probe = fs.realpathSync(process.argv[1])
if (typeof api.registerHooks !== 'function') {
  fs.writeFileSync(process.argv[2], 'true')
} else {
  let compiles = false
  let compile = api.Module.prototype._compile
  api.Module.prototype._compile = function (content, filename, ...rest) {
    if (filename === probe) {
      compiles = true
    }
    return compile.call(this, content, filename, ...rest)
  }
  api.registerHooks({ load: (url, context, next) => next(url, context) })
  import(require('url').pathToFileURL(probe).href).then(() => {
    fs.writeFileSync(process.argv[2], String(compiles))
  })
}
`

/**
 * Asks a Node binary for its version, whether it strips TypeScript types by
 * default (`process.features.typescript`, Node 22.18 and later), and whether it
 * compiles CommonJS modules through `Module.prototype._compile` once a
 * synchronous module hook is registered, which some versions do not do, such as
 * Node 22.15 to 22.22.2 and 24.0 to 24.11.0. The last question goes to the
 * binary itself, without `NODE_OPTIONS`, whose loaders could make the import of
 * its empty CommonJS file fail or change; that file goes to the work directory,
 * and so do the answers (`askNode`). The error of a binary that cannot answer
 * names the question and gives what the binary printed to its standard error,
 * else how it ended or why it did not start; one that ends without an answer is
 * told so, with the modules its `NODE_OPTIONS` loads, which can end it first,
 * and what it printed.
 *
 * @param node - Path or name of the Node binary.
 * @param directory - Work directory of the run.
 * @returns Version, such as `v22.12.0`, whether types are stripped, and whether
 *   `_compile` compiles CommonJS modules.
 * @throws {Error} When the binary cannot run or answer.
 */
export async function readNodeRuntime(
  node: string,
  directory: string,
): Promise<{ typescript: boolean; compiles: boolean; version: string }> {
  let [version, typescript] = (await askNode(node, {
    failure: `mootant cannot run Node at ${node}`,
    answer: path.join(directory, 'runtime.json'),
    flags: ['-e', RUNTIME_PROBE],
    env: process.env,
  })) as [string, boolean]
  let probe = path.join(directory, 'probe.cjs')
  writeFileSync(probe, '')
  let environment = { ...process.env }
  delete environment['NODE_OPTIONS']
  let compiles = (await askNode(node, {
    failure: `mootant cannot ask Node at ${node} whether it compiles CommonJS modules through Module.prototype._compile`,
    answer: path.join(directory, 'compiles.json'),
    flags: ['-e', COMPILE_PROBE, probe],
    env: environment,
  })) as boolean
  return { typescript, compiles, version }
}

/**
 * Runs a Node binary and gives what it printed.
 *
 * @param node - Path or name of the Node binary.
 * @param run - Arguments, environment and the start of the error message.
 * @param run.flags - Arguments of the binary.
 * @param run.env - Environment variables of the process.
 * @param run.failure - Start of the error message.
 * @returns Standard output and then standard error of the process, trimmed.
 * @throws {Error} When the binary cannot start or exits with an error, with its
 *   standard error, else how it ended or the reason it did not start.
 */
function runNode(
  node: string,
  run: { env: NodeJS.ProcessEnv; failure: string; flags: string[] },
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(node, run.flags, { env: run.env }, (error, stdout, stderr) => {
      if (error === null) {
        resolve(`${stdout.trim()}\n${stderr.trim()}`.trim())
      } else {
        let printed = stderr.trim()
        reject(
          new Error(
            `${run.failure}: ${printed === '' ? describeFailure(error) : printed}`,
          ),
        )
      }
    })
  })
}

/**
 * Runs a Node binary with a script that writes its answer, as JSON, to the file
 * it gets as its last argument, and reads that answer. A file carries it, not
 * the standard output, where the modules the binary loads first can print
 * before and after the answer, replace `console.log` or fill the pipe.
 *
 * @param node - Path or name of the Node binary.
 * @param question - Arguments, environment, answer file and the start of the
 *   error message.
 * @param question.answer - File the script writes its answer to.
 * @param question.flags - Arguments of the binary before that file.
 * @param question.env - Environment variables of the process.
 * @param question.failure - Start of the error message.
 * @returns The answer.
 * @throws {Error} When the binary cannot start, exits with an error or ends
 *   without an answer.
 */
async function askNode(
  node: string,
  question: {
    env: NodeJS.ProcessEnv
    failure: string
    flags: string[]
    answer: string
  },
): Promise<unknown> {
  let printed = await runNode(node, {
    ...question,
    flags: [...question.flags, question.answer],
  })
  try {
    return JSON.parse(readFileSync(question.answer, 'utf8'))
  } catch {
    throw new Error(
      `${question.failure}: ${describeNoAnswer(printed, question.env['NODE_OPTIONS'])}`,
    )
  }
}

/**
 * Tells how a Node process that exited without an error gave no answer.
 *
 * @param printed - What the process printed.
 * @param nodeOptions - `NODE_OPTIONS` of the process, whose modules can end it
 *   before its script answers.
 * @returns That it ended without an answer, the modules `NODE_OPTIONS` loads,
 *   to check, when it loads any, and what it printed.
 */
function describeNoAnswer(printed: string, nodeOptions = ''): string {
  let modules = listFlagValues(readNodeOptions(nodeOptions), LOADER_FLAGS)
  let advice =
    modules.length === 0 ?
      ''
    : `; check the modules that NODE_OPTIONS loads: ${modules.join(', ')}`
  return `it ended without an answer${advice}${printed === '' ? '' : `; it printed: ${printed}`}`
}

/**
 * Tells how a Node process that printed nothing to its standard error failed.
 *
 * @param error - Error of `execFile`.
 * @returns The signal or exit code that ended the process, or the reason it did
 *   not start.
 */
function describeFailure(error: ExecFileException): string {
  if (typeof error.signal === 'string') {
    return `it was stopped by ${error.signal}`
  }
  return typeof error.code === 'number' ?
      `it exited with code ${error.code}`
    : error.message
}
