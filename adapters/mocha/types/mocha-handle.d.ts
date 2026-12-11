import type { ProcessHandle } from '../../shared/types/process-handle'
import type { MochaInspectRecord } from './mocha-inspect-record'
import type { MochaPackage } from './mocha-package'
import type { MochaState } from './mocha-state'

/**
 * Live Mocha session: how it starts test processes (`ProcessHandle`), whose
 * arguments run Mocha's command line with the project's arguments, what the
 * inspect found, and what its runs learned.
 */
export interface MochaHandle extends ProcessHandle {
  /**
   * What the inspect found that a run of the project's Mocha runs.
   */
  inspect: MochaInspectRecord

  /**
   * The project's Mocha.
   */
  mocha: MochaPackage

  /**
   * What the runs of the session learned for later runs.
   */
  state: MochaState

  /**
   * Absolute path of mootant's reporter module in the work directory; it is
   * never a dependency.
   */
  reporter: string

  /**
   * Absolute path of mootant's preload; its directory is never a dependency.
   */
  preload: string

  /**
   * Most test processes at once.
   */
  workers: number

  /**
   * Whether the test processes load tsx, so `tsconfig.json` files decide how
   * modules compile.
   */
  tsx: boolean
}
