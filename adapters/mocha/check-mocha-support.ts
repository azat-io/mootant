import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { MochaOptions } from './types/mocha-options'

import { createWarning } from '../shared/create-warning'

/**
 * Refuses the Mocha options mootant cannot run with, and warns about those it
 * overrides. Each option counts under its dashed name and under its camelCase
 * one, since a JS rc file keeps its keys as written and Mocha honours both, and
 * any value that is not falsy turns it on, as in Mocha. `--watch` would run the
 * tests again on every change, and `--dry-run` passes every test without
 * running it. Every unit runs one test file with `--no-parallel` and
 * `--no-bail`.
 *
 * @param options - Options of the run as the inspect read them.
 * @returns Warnings about the options mootant overrides.
 * @throws {Error} When the options watch the files or ask for a dry run.
 */
export function checkMochaSupport(options: MochaOptions): Diagnostic[] {
  if (options['watch']) {
    throw new Error(
      'mootant runs each test file once; remove --watch from the Mocha command.',
    )
  }
  if (options['dry-run'] || options['dryRun']) {
    throw new Error(
      'mootant needs the tests to run; remove --dry-run from the Mocha command.',
    )
  }
  let diagnostics: Diagnostic[] = []
  if (options['parallel']) {
    diagnostics.push(
      createWarning(
        'mootant runs each test file in a process of its own, so --parallel of the Mocha options is overridden.',
      ),
    )
  }
  if (options['bail']) {
    diagnostics.push(
      createWarning(
        'mootant runs every test of a file, so --bail of the Mocha options is overridden; an isolated unit still stops at its first failure after the mutant is reached.',
      ),
    )
  }
  return diagnostics
}
