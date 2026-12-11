/**
 * A path in the package `@babel/register`.
 */
const BABEL_REGISTER = /[/\\]node_modules[/\\]@babel[/\\]register[/\\]/u

/**
 * Tells whether a test process loaded `@babel/register`, whose version 8
 * compiles in a worker thread that reads Babel's config files where the tracker
 * does not see them; version 7 compiles in the process's own thread unless the
 * project picks its experimental worker.
 *
 * @param files - Absolute paths of the modules the process loaded, or of what
 *   it depended on.
 * @returns Whether one of them is in `@babel/register`.
 */
export function loadsBabelRegister(files: Iterable<string>): boolean {
  return [...files].some(file => BABEL_REGISTER.test(file))
}
