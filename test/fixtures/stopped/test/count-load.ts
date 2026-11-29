import { appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Counts the loads of a test file in the directory `MOOTANT_LOADS` names, one
 * line each in a file named after it: the first is the dry run, the second the
 * first unit of its mutant.
 *
 * @param name - Name of the test file.
 * @returns Number of the load, or 0 without the variable.
 */
export function countLoad(name: string): number {
  let directory = process.env['MOOTANT_LOADS']
  if (directory === undefined) {
    return 0
  }
  let log = path.join(directory, name)
  appendFileSync(log, 'load\n')
  return readFileSync(log, 'utf8').split('\n').filter(Boolean).length
}
