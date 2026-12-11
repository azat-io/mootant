/**
 * Data the preload passes to the module hooks it registers with
 * `module.register()`, which run in a thread of their own.
 */
export interface HooksData {
  /**
   * Real absolute path of the test file, when the adapter receives the call
   * appended to it.
   */
  main?: string

  /**
   * Absolute path of the switch plan (`SwitchPlan`).
   */
  plan: string

  /**
   * Absolute path of the out file.
   */
  out: string
}
