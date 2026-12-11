import { collectNodeDependencies } from '../shared/collect-node-dependencies'
import { compareCodeUnits } from '../../core/compare-code-units'

/**
 * Lists what a test file depended on in a test process of node:test that
 * reached its end (`collectNodeDependencies`), with the default snapshot file
 * of the test file (`<file>.snapshot`), whether it exists or not, which
 * node:test's snapshot assertions read.
 *
 * @param input - Records of the process and what to look up.
 * @returns Absolute paths, sorted, or null when the process did not reach its
 *   end or compiled in Babel's worker thread.
 */
export function collectNodeTestDependencies(
  input: Parameters<typeof collectNodeDependencies>[0],
): string[] | null {
  let dependencies = collectNodeDependencies(input)
  return dependencies === null ? null : (
      [...new Set([...dependencies, `${input.file}.snapshot`])].toSorted(
        compareCodeUnits,
      )
    )
}
