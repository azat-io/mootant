/**
 * Listing of the names of an environment proxy in the current synchronous run,
 * and how far it got (`createEnvironmentProxy`).
 */
export interface EnvironmentListing {
  /**
   * Last read of the listing, while no other read came after it: the name and
   * whether its value was read rather than its descriptor; or null.
   */
  last: { value: boolean; name: string } | null

  /**
   * Names whose value a listing that reads the values after all descriptors, in
   * any order, as `JSON.stringify` and Node passing them to a child process do,
   * has yet to read; or null before it reads one.
   */
  unread: Set<string> | null

  /**
   * Name the listing reads at the moment through another proxy, which then
   * reads it from its own target, as Vitest's `import.meta.env` reads
   * `process.env`, or null.
   */
  nested: string | null

  /**
   * Variables counted by name only that the listing read so far, reported at
   * the end of the synchronous run unless the listing reads every name first.
   */
  deferred: string[]

  /**
   * Names read by value right before the listing, which rest destructuring
   * leaves out of it.
   */
  taken: Set<string>

  /**
   * Number of descriptors the listing asked for.
   */
  described: number

  /**
   * Names the listing returned, in its order.
   */
  names: string[]

  /**
   * Number of values the listing read.
   */
  copied: number

  /**
   * Index in `names` after the last name the listing asked the descriptor of.
   */
  next: number
}
