import type { EventEmitter } from 'node:events'

import type { MochaSuite } from './mocha-suite'

/**
 * Mocha's runner, which emits the events of a run to its reporter, as much of
 * it as mootant's reporter and tracker read.
 */
export interface MochaRunner extends Pick<EventEmitter, 'on'> {
  /**
   * Where the run is: `idle` until it starts, also while Mocha reports an
   * uncaught error that came before the start as a run of its own; `running`
   * from just before its `start` event; `stopped` once its `end` event was
   * handled.
   */
  state: 'running' | 'stopped' | 'idle'

  /**
   * Options the runner was made with, of which mootant reads `failZero`, as
   * Mocha reads it: any truthy value turns it on.
   */
  _opts: { failZero?: unknown }

  /**
   * Root suite.
   */
  suite: MochaSuite

  /**
   * Stops the run before its next test; the hooks around the tests that ran
   * still run.
   */
  abort(): unknown

  /**
   * Tests Mocha counted for the run as it made the runner, or after `--grep`.
   */
  total: number
}
