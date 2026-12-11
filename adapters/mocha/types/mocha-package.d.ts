import type { MochaModules } from './mocha-modules'

/**
 * The project's Mocha, as resolved from its root.
 */
export interface MochaPackage {
  /**
   * Modules mootant requires by path.
   */
  modules: MochaModules

  /**
   * Absolute real path of Mocha's directory.
   */
  directory: string

  /**
   * Version of Mocha, such as `12.0.3`.
   */
  version: string
}
