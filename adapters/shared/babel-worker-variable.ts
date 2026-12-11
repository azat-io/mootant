/**
 * Variable that `@babel/register` reads as it loads when it compiles in a
 * worker thread: version 8 always, version 7 in its experimental worker. It is
 * never set in the main thread, so a read of it tells that the worker loads
 * Babel's config files, plugins and presets where the tracker does not see
 * them.
 */
export const BABEL_WORKER_VARIABLE =
  '___INTERNAL___IS_INSIDE_BABEL_REGISTER_WORKER___'
