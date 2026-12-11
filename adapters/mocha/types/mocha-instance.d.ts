import type { EventEmitter } from 'node:events'

/**
 * A Mocha instance, as much of it as the wrapped loaders read and change.
 */
export interface MochaInstance {
  /**
   * Root suite, which emits `pre-require` and `post-require` with each file it
   * loads, before and after the file runs.
   */
  suite: Pick<EventEmitter, 'prependListener' | 'on'>

  /**
   * Absolute paths of the files to load, in order: the `--file` files, then
   * those of the spec.
   */
  files: string[]
}
