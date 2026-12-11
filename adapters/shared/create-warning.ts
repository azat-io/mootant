import type { Diagnostic } from '../../types/mutant/diagnostic'

/**
 * Creates a warning about the test command.
 *
 * @param message - Text of the warning.
 * @returns The diagnostic.
 */
export function createWarning(message: string): Diagnostic {
  return {
    code: 'config-overridden',
    severity: 'warning',
    column: null,
    line: null,
    file: null,
    message,
  }
}
