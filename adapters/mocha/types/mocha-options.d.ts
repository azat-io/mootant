/**
 * Options of a Mocha run as Mocha's `loadOptions` gives them: the names as
 * written, dashed on the command line, as a JS rc file has them otherwise.
 */
export interface MochaOptions {
  /**
   * Node flags without their dashes, which `bin/mocha.js` moves onto Node's
   * command line.
   */
  'node-option'?: string[]

  /**
   * Any other option, as Mocha gave it.
   */
  [name: string]: unknown

  /**
   * Extensions of the test files in directories of the spec.
   */
  extension?: string[]

  /**
   * Whether directories of the spec are searched with their subdirectories.
   */
  recursive?: boolean

  /**
   * Modules Mocha requires before the test files: paths from the root, or names
   * of packages.
   */
  require?: string[]

  /**
   * Patterns of files the spec leaves out.
   */
  ignore?: string[]

  /**
   * Files Mocha loads before the files of the spec.
   */
  file?: string[]

  /**
   * Whether the files of the spec are sorted.
   */
  sort?: boolean

  /**
   * Files, directories and patterns of the spec.
   */
  _: string[]
}
