import { writeFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { MochaInspectRecord } from './types/mocha-inspect-record'
import type { MochaInspectUnit } from './types/mocha-inspect-unit'
import type { MochaPackage } from './types/mocha-package'
import type { MochaCommand } from './types/mocha-command'

import { runTestProcess } from '../shared/run-test-process'
import { KEPT_OUTPUT } from './kept-output'

/**
 * Reads what a run of the project's Mocha runs, once, in a test process of its
 * own (`runTestProcess`): `node`, the command's own Node flags, then mootant's
 * preload as the main module, where a plain run has `bin/mocha.js`, with
 * Mocha's arguments as the command has them, in the project root, with the
 * units' environment and the unit in `MOOTANT_UNIT`. So the modules that these
 * flags and `NODE_OPTIONS` load run first, as they run before `bin/mocha.js`,
 * and the rc file sees what they set; Node runs the main module in the main
 * thread only, under a legacy loader too. The preload reads the options, the rc
 * file and the test files with Mocha's own modules, writes one record and ends
 * the process (`inspectOptions`), so a JS rc file runs as project code outside
 * mootant's process, and the modules of Mocha's `--require` do not run. When
 * `bin/mocha.js` would spawn a child, the record holds the whole environment
 * that the child inherits, so the out file is removed once read, and the record
 * keeps only the variables that differ from the units' environment, a removed
 * one as null. Like plain Mocha, an rc file or a Node preload that never
 * returns is not bounded. What the process printed goes to the context's
 * `onOutput`, with no test file, such as Mocha's warning about a pattern that
 * matches no file. Only its last `KEPT_OUTPUT` characters are kept, for that
 * and for the error, as the dry run keeps those of a unit, so what an rc file
 * prints without end does not fill mootant's memory.
 *
 * @param input - How to run the inspect.
 * @param input.context - Context of the session.
 * @param input.command - The Mocha command of the session.
 * @param input.groups - Process groups of the session's test processes that
 *   run, which hold the inspect's while it runs.
 * @param input.env - Environment variables of the units.
 * @param input.mocha - The project's Mocha.
 * @param input.preload - Absolute path of mootant's preload.
 * @returns The record of the inspect.
 * @throws {Error} When the process ends without the record, with the end of
 *   what it printed, such as Mocha's error about an option or the missing test
 *   files.
 * @throws The reason of the context's signal once it aborted.
 */
export async function inspectMocha(input: {
  context: AdapterContext
  env: NodeJS.ProcessEnv
  command: MochaCommand
  groups: Set<number>
  mocha: MochaPackage
  preload: string
}): Promise<MochaInspectRecord> {
  let { context, command, preload, mocha } = input
  context.signal?.throwIfAborted()
  let out = path.join(context.workDirectory, 'inspect.jsonl')
  writeFileSync(out, '')
  let unit: MochaInspectUnit = {
    moves: command.binary !== '_mocha',
    modules: mocha.modules,
    mode: 'inspect',
    out,
  }
  let output = ''
  let outcome = await runTestProcess<MochaInspectRecord>({
    onOutput: text => {
      output = (output + text).slice(-KEPT_OUTPUT)
    },
    env: { ...input.env, MOOTANT_UNIT: JSON.stringify(unit) },
    args: [...command.nodeFlags, preload, ...command.args],
    deadline: () => Infinity,
    node: process.execPath,
    groups: input.groups,
    cwd: context.root,
    out,
  })
  let [record] = outcome.records
  rmSync(out, { force: true })
  let printed = output.trim()
  if (record === undefined) {
    let how =
      outcome.code === null ?
        `was stopped by ${outcome.signal}`
      : `exited with code ${outcome.code}`
    throw new Error(
      `Mocha ${how} before it listed the test files of ${context.root}${printed === '' ? '.' : `:\n${printed}`}`,
    )
  }
  if (record.child !== null) {
    let { env } = record.child
    let names = new Set([...Object.keys(input.env), ...Object.keys(env)])
    let changed: Record<string, string | null> = {}
    for (let name of names) {
      let value = env[name] ?? null
      if (value !== (input.env[name] ?? null)) {
        changed[name] = value
      }
    }
    record.child.env = changed
  }
  if (printed !== '') {
    context.onOutput?.(output, null)
  }
  return record
}
