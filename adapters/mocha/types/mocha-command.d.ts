import type { Diagnostic } from '../../../types/mutant/diagnostic'

/**
 * Test command of a project as mootant reads it from a script or the options:
 * one Mocha call.
 */
export interface MochaCommand {
  /**
   * Environment variables the command sets, with the shell variables in their
   * values expanded.
   */
  env: Record<string, string>

  /**
   * Warnings about what the command gives and mootant leaves out.
   */
  diagnostics: Diagnostic[]

  /**
   * Node flags before the binary, each followed by its value.
   */
  nodeFlags: string[]

  /**
   * Words after the binary, which are Mocha's arguments, with globs as the
   * shell that runs the scripts hands them over (`findMochaCommand`).
   */
  args: string[]

  /**
   * Last part of the binary or the script that runs Mocha: `mocha`, `_mocha` or
   * `mocha.js`.
   */
  binary: string
}
