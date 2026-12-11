import type { AdapterContext } from '../../../types/adapter/adapter-context'

/**
 * Live session of an adapter that runs each unit in a test process of its own:
 * how it starts test processes. Each adapter's handle adds what its runs need
 * and learned.
 */
export interface ProcessHandle {
  /**
   * What the runs of the session learned; shared code counts in it the test
   * processes started in the session, which names their out files.
   */
  state: { count: number }

  /**
   * Context the core started the session with.
   */
  context: AdapterContext

  /**
   * Environment variables of every test process, before `MOOTANT_UNIT` or
   * `MOOTANT_UNIT_FD`.
   */
  env: NodeJS.ProcessEnv

  /**
   * Process groups of the session's test processes that run, which closing the
   * session stops; another session's stay.
   */
  groups: Set<number>

  /**
   * Whether the module hooks of the test processes send CommonJS modules
   * through Node's CommonJS loader, since the Node binary compiles them past
   * `Module.prototype._compile` once a synchronous hook is registered
   * (`readNodeRuntime`).
   */
  commonjs: boolean

  /**
   * Most spare test processes of an isolated run at once
   * (`createSpareProcesses`), or 0 for none.
   */
  spares: number

  /**
   * Arguments of every test process between the Node binary and its test file:
   * mootant's preload first, unless `NODE_OPTIONS` loads modules and carries
   * it, then the adapter's flags.
   */
  args: string[]

  /**
   * Whether test processes get their unit as a line on file descriptor 3 rather
   * than in `MOOTANT_UNIT`; not on Windows.
   */
  pipe: boolean

  /**
   * Node binary of the test processes.
   */
  node: string
}
