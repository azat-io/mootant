import type { ProcessUnit } from '../../shared/types/process-unit'

/**
 * What one test process of a Mocha run runs, as the main process passes it to
 * the preload, JSON encoded (`readUnit`): a test file, or every test file Mocha
 * collects.
 */
export interface MochaUnit extends ProcessUnit {
  /**
   * Absolute path of the test file the unit loads after the `--file` files, or
   * null to load every file Mocha collects.
   */
  file: string | null

  /**
   * Absolute paths of the `--file` files, which Mocha loads first, in order
   * (`MochaInspectRecord`).
   */
  setup: string[]

  /**
   * Absolute real path of `lib/mocha` of the project's Mocha, `.cjs` from 12
   * (`MochaModules`), which the preload requires before any module of the
   * project.
   */
  mocha: string
}
