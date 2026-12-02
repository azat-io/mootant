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
   * Variables the hash of all variables leaves out though code may read them by
   * name, such as the ids of a CI run (`CI_RUN_VARIABLES`): a read of one
   * during a listing is reported unless it is part of the listing.
   */
  byName: ReadonlySet<string>

  /**
   * Variables never reported.
   */
  ignored: Set<string>
}
