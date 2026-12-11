/**
 * What one test process runs, as the main process passes it to the preload,
 * JSON encoded (`readUnit`). Each adapter's unit adds fields of its own.
 */
export interface ProcessUnit {
  /**
   * Kind of the run: a dry run records the sites each try evaluates; an
   * isolated unit keeps its mutant active through the whole file.
   */
  mode: 'isolated' | 'dry'

  /**
   * Evaluations of mutant sites the whole process may make, load included, or
   * null for no limit.
   */
  hitLimit: number | null

  /**
   * Id of the mutant active from the start, or null for the original code.
   */
  mutant: string | null

  /**
   * Whether the synchronous module hook sends CommonJS modules through Node's
   * CommonJS loader, since Node compiles them past `Module.prototype._compile`
   * otherwise (`readNodeRuntime`).
   */
  commonjs: boolean

  /**
   * Work directory of the run, whose files never count as inputs.
   */
  directory: string

  /**
   * Whether the unit stops starting tests once a test failed after the mutant
   * was reached. False in a dry run.
   */
  bail: boolean

  /**
   * Absolute path of the switch plan (`SwitchPlan`).
   */
  plan: string

  /**
   * Project root; reads outside it count too (`createInputFilter`).
   */
  root: string

  /**
   * Absolute path of the out file the process appends its records to.
   */
  out: string
}
