/**
 * Environment variables that change verdicts of code that never reads them
 * through `process.env`: dates and collation, the mode libraries pick up,
 * `NODE_ICU_DATA`, which Node reads as it starts and which changes the data
 * behind `Intl`, and `NODE_PATH` and `NODE_PRESERVE_SYMLINKS`, which Node reads
 * before any module and which change which files load.
 */
export const VERDICT_VARIABLE_PATTERN =
  /^(?:LANG|LC_.+|NODE_ENV|NODE_ICU_DATA|NODE_PATH|NODE_PRESERVE_SYMLINKS|TZ)$/u
