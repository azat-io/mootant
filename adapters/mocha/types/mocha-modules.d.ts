/* Cspell:words unparse unparser */

/**
 * Modules of the project's Mocha that mootant requires by path, named as the
 * major version names them: `.js` up to 11, `.cjs` from 12, and the unparser of
 * `bin/mocha.js`.
 */
export interface MochaModules {
  /**
   * Absolute real path of `lib/cli/collect-files`, which lists the test files.
   */
  collectFiles: string

  /**
   * Absolute real path of `lib/cli/node-flags`, which tells Node's flags apart.
   */
  nodeFlags: string

  /**
   * Absolute real path of `lib/cli/options`, which merges the options.
   */
  options: string

  /**
   * Absolute real path of the module that `bin/mocha.js` writes Mocha's options
   * back into arguments with for the child it spawns: `lib/cli/unparse-args.js`
   * from 12, else the yargs-unparser that `bin/mocha.js` requires.
   */
  unparse: string

  /**
   * Absolute real path of `lib/cli/config`, which finds the config file.
   */
  config: string

  /**
   * Absolute real path of `lib/mocha`, Mocha's class.
   */
  mocha: string
}
