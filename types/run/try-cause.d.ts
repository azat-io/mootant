/**
 * How a mutant was detected:
 *
 * - `assertion`: a test or hook failed;
 * - `stray-error`: an unhandled error that the test runner counts (isolated path
 *   only; in batch it makes the try doubtful);
 * - `load-error`: the test file failed to load with the mutant active, in a unit
 *   that reached the mutant or for a mutant that a test file reaches while
 *   loading;
 * - `hook-error`: a suite hook (such as `beforeAll`/`before`, `afterAll`/`after`,
 *   `aroundAll`) or the file teardown, such as the cleanup of a worker-scoped
 *   fixture or the teardown of the test environment, failed with the mutant
 *   active, or the test file failed outside its tests (isolated path);
 * - `crash`: the worker died with the mutant active, and again in a later run of
 *   the unit (isolated path);
 * - `hit-limit`: the hit counter stopped a loop or far hotter code (confirmed
 *   with doubled time and `factor × floor` more evaluations);
 * - `time-limit`: a timer stopped stuck or far slower code (confirmed with
 *   doubled time);
 * - `hang`: the watchdog stopped a worker that was stuck or far slower with the
 *   mutant active (confirmed like `time-limit`).
 */
export type TryCause =
  | 'stray-error'
  | 'load-error'
  | 'hook-error'
  | 'time-limit'
  | 'assertion'
  | 'hit-limit'
  | 'crash'
  | 'hang'
