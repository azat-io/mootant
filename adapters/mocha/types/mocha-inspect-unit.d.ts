import type { MochaModules } from './mocha-modules'

/**
 * What the test process of the inspect runs, as the main process passes it to
 * the preload, JSON encoded (`readUnit`): it reads the project's options and
 * test files with Mocha's own modules, writes one record and ends the process,
 * where Mocha's command line never runs.
 */
export interface MochaInspectUnit {
  /**
   * Modules of the project's Mocha that the inspect calls, by absolute path.
   */
  modules: MochaModules

  /**
   * Kind of the run.
   */
  mode: 'inspect'

  /**
   * Whether the binary of the command moves Node flags among Mocha's options
   * onto Node's command line, as `bin/mocha.js` does; `_mocha` never does.
   */
  moves: boolean

  /**
   * Absolute path of the out file the process appends its record to.
   */
  out: string
}
