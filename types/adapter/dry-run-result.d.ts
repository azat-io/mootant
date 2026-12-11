import type { DryFile } from './dry-file'
import type { DryTest } from './dry-test'

/**
 * What a dry run observed.
 */
export interface DryRunResult {
  /**
   * Workers the adapter stopped because a try or the work outside tries ran
   * past `DryRunRequest.timeouts`: the test file, the id and full name of the
   * test, or null outside tests, and optionally the end of a sentence that
   * names the time the worker had (`budget`), such as `60 s`; without it the
   * core says the budget plus the timeouts of the test and its hooks, or of its
   * suite hooks outside tests, so an adapter whose watchdog adds less sets it.
   */
  hung: {
    test: string | null
    name: string | null
    budget?: string
    file: string
  }[]

  /**
   * Switched files the tests loaded past the adapter, so it could not serve
   * them, each with the end of a sentence that names how, such as `a test loads
   * it through require() of an ES module, which Node before 22.15 runs past
   * module hooks`; the core reports it for a file never served. Optional: an
   * adapter that cannot tell leaves it out.
   */
  unserved?: { reason: string; file: string }[]

  /**
   * Switched files whose loaded text differed from `original`.
   */
  mismatched: string[]

  /**
   * Ids of the mutants whose sites the test runner evaluated outside the test
   * workers since the session started, where the adapter cannot switch mutants,
   * such as in a global setup file; sorted. The core gives such a mutant
   * `Error` unless a test kills it or times out.
   */
  outside: string[]

  /**
   * Switched files the runner served at least once. A switched file outside
   * this list was never loaded through the adapter (no test imports it, or
   * tests load built output, an external or a pre-bundled dependency) and its
   * mutants cannot be reached.
   */
  served: string[]

  /**
   * Test files that ran and loaded a mutated file, hung or failed outside their
   * tests, or that the request named, sorted by path.
   */
  files: DryFile[]

  /**
   * Tests that ran in `files`, in file order; skipped and todo tests are not
   * listed.
   */
  tests: DryTest[]
}
