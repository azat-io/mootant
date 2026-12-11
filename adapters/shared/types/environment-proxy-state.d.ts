import type { EnvironmentListing } from './environment-listing'

/**
 * Tracking state an environment proxy reads at every trap
 * (`createEnvironmentProxy`).
 */
export interface EnvironmentProxyState {
  /**
   * Receiver of the names of the variables read, `*` when code listed them all,
   * or null while nothing records.
   */
  record: ((name: string) => void) | null

  /**
   * Listing of the variables in the current synchronous run, whose reads of
   * each name, as spreading or `Object.keys` make them, are part of `*` rather
   * than variables code read by name; or null.
   */
  listing: EnvironmentListing | null

  /**
   * Variables counted by name even during a listing: those the hash of all
   * variables leaves out, such as the ids of a CI run (`CI_RUN_VARIABLES`), and
   * the variable that marks Babel's worker thread, which the dependency lists
   * look up among the reads (`collectNodeDependencies`). A read of one during a
   * listing is reported, unless it is part of the listing and `late` is false.
   */
  byName: ReadonlySet<string>

  /**
   * Variables never reported.
   */
  ignored: Set<string>

  /**
   * Whether a read of a variable counted by name that a listing takes is
   * reported at once, rather than at the end of the synchronous run unless the
   * listing goes through every name, since the process may end first; false
   * when omitted.
   */
  late?: boolean
}
