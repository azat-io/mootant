import type { ProcessUnit } from '../../shared/types/process-unit'

/**
 * What one test process runs, as the main process passes it to the preload in
 * the `MOOTANT_UNIT` environment variable, JSON encoded.
 */
export interface NodeTestUnit extends ProcessUnit {
  /**
   * Tests that failed in the dry run of a test file that still exited with 0,
   * such as failing todo tests, by full name and occurrence (`NodeTestTry`);
   * their failures never count and never stop the unit. Empty in a dry run.
   */
  expected: { occurrence: number; name: string }[]
}
