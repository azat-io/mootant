import type { ChildProcess } from 'node:child_process'

import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'

import type { TestProcessOutcome } from './types/test-process-outcome'
import type { ProcessHandle } from './types/process-handle'
import type { ProcessWatch } from './types/process-watch'
import type { ProcessUnit } from './types/process-unit'

import { runTestProcess } from './run-test-process'

/**
 * Runs one test file in a test process of the session (`runTestProcess`):
 * mootant's preload and the project's flags, then the test file, in the project
 * root, with an out file of its own in the work directory, removed once read.
 * Without a test file the command line names none, so the test runner runs
 * every test file it collects. The process gets its unit, which adds the work
 * directory, the project root, the session's CommonJS route and the out file to
 * the test file and the adapter's fields, as a line on file descriptor 3, or,
 * where the session sends none that way (`ProcessHandle.pipe`), in
 * `MOOTANT_UNIT`; a spare process of the test file, started before, may run it
 * instead. What the process writes goes to the context's `onOutput` with the
 * test file, or null without one. Once the run is interrupted
 * (`AdapterContext.signal`), no process starts.
 *
 * @param handle - Live session.
 * @param input - Test file, the adapter's fields of its unit, its deadline and
 *   a spare process, if any.
 * @param input.file - Absolute path of the test file, or null for every test
 *   file the test runner collects.
 * @param input.deadline - Deadline of the watchdog from what is known of the
 *   process.
 * @param input.spare - Spare process of the test file to run in, if any.
 * @returns What the process left behind.
 * @throws The reason of the context's signal once it aborted.
 */
export async function runTestFile<Unit extends ProcessUnit, Entry>(
  handle: ProcessHandle,
  input: {
    deadline(watch: ProcessWatch<Entry>): number
    spare?: ChildProcess
    file: string | null
  } & Omit<Unit, 'directory' | 'commonjs' | 'root' | 'out'>,
): Promise<TestProcessOutcome<Entry>> {
  let { context, state } = handle
  context.signal?.throwIfAborted()
  let { deadline, spare, ...fields } = input
  let { file } = fields
  let directory = path.join(context.workDirectory, 'out')
  mkdirSync(directory, { recursive: true })
  let out = path.join(directory, `${state.count}.jsonl`)
  state.count += 1
  writeFileSync(out, '')
  let unit: ProcessUnit = {
    ...fields,
    directory: context.workDirectory,
    commonjs: handle.commonjs,
    root: context.root,
    out,
  }
  let { onOutput } = context
  let text = JSON.stringify(unit)
  try {
    return await runTestProcess({
      ...(onOutput !== undefined && {
        onOutput: output => {
          onOutput(output, file)
        },
      }),
      ...(handle.pipe && { unit: text }),
      ...(spare !== undefined && { spare }),
      env: {
        ...handle.env,
        ...(handle.pipe ? { MOOTANT_UNIT_FD: '3' } : { MOOTANT_UNIT: text }),
      },
      args: file === null ? handle.args : [...handle.args, file],
      groups: handle.groups,
      node: handle.node,
      cwd: context.root,
      deadline,
      out,
    })
  } finally {
    rmSync(out, { force: true })
  }
}
