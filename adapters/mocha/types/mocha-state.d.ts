import type { Diagnostic } from '../../../types/mutant/diagnostic'
import type { DryFile } from '../../../types/adapter/dry-file'
import type { DryTest } from '../../../types/adapter/dry-test'

/**
 * What the runs of a Mocha session learned for later runs.
 */
export interface MochaState {
  /**
   * What the latest instrumented dry run that reported a test file reported of
   * it: the file and its tests, by test file.
   */
  instrumented: Map<string, { tests: DryTest[]; entry: DryFile }>

  /**
   * Errors of global teardown that failed in dry runs, one per message, each
   * naming the first reported test file whose unit it failed in, by message;
   * closing the session gives them.
   */
  teardownErrors: Map<string, Diagnostic>

  /**
   * Absolute paths of the modules each test file loaded in its last dry run, by
   * test file.
   */
  modules: Map<string, Set<string>>

  /**
   * Absolute path of the switch plan of the last instrumented dry run, or null
   * before one.
   */
  plan: string | null

  /**
   * Test processes started in the session, which names their out files.
   */
  count: number
}
