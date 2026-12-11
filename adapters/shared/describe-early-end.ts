/**
 * Describes a test process of a dry run that ended before mootant set up its
 * module hooks, which leaves no start record: mootant's preload did not load or
 * failed, so no test of the file ran where mootant could see it.
 *
 * @param outcome - What the process left behind.
 * @param outcome.signal - Signal that ended it, such as `SIGKILL`, or null.
 * @param outcome.code - Exit code, or null when a signal ended it.
 * @param outcome.hung - Whether the watchdog stopped it past its deadline.
 * @param input - Test file and time limit of the process.
 * @param input.display - Path of the test file relative to the project root.
 * @param input.limit - Milliseconds the watchdog gives a process without
 *   records.
 * @returns A sentence.
 */
export function describeEarlyEnd(
  outcome: { signal: string | null; code: number | null; hung: boolean },
  input: { display: string; limit: number },
): string {
  let ending = `exited with code ${outcome.code}`
  if (outcome.hung) {
    ending = `ran past its time limit of ${input.limit / 1000} s and was stopped`
  } else if (outcome.code === null) {
    ending = `was stopped by ${outcome.signal}`
  }
  return `The test process of ${input.display} ${ending} before mootant set up its module hooks.`
}
