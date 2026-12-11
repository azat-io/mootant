/**
 * Mark of a character the shell keeps as written that it would expand
 * otherwise: a `$` or a backtick in single quotes, after a backslash or right
 * before a quote, and a `*`, `?` or `[` in quotes or after a backslash. No word
 * of a command can hold it.
 */
export const KEPT = '\0'
