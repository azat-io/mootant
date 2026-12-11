import { writeMainThreadPreload } from './write-main-thread-preload'
import { readNodeOptions } from './read-node-options'
import { listFlagValues } from './list-flag-values'
import { placePreload } from './place-preload'

/**
 * Flags of legacy loaders, whose hooks run before mootant's module hooks.
 */
const LEGACY_LOADER_FLAGS = new Set(['--experimental-loader', '--loader'])

/**
 * Puts mootant's preload where it runs before every module a test process loads
 * first (`placePreload`). With a legacy loader among the flags or in
 * `NODE_OPTIONS`, Node runs every `--require` module again in the thread of
 * that loader's hooks, so the first `--require` of the command line is then a
 * module that requires the preload in the main thread only
 * (`writeMainThreadPreload`), after the modules `NODE_OPTIONS` requires.
 *
 * @param input - The test processes and the preload.
 * @param input.env - Environment variables of the test processes.
 * @param input.flags - Node flags of the test processes.
 * @param input.directory - Work directory of the session, which gets the module
 *   that requires the preload.
 * @param input.preload - Absolute path of mootant's preload.
 * @returns Flags and variables with the preload, and the modules of the legacy
 *   loaders, in order.
 */
export function placeTestPreload(input: {
  flags: readonly string[]
  env: NodeJS.ProcessEnv
  directory: string
  preload: string
}): { env: NodeJS.ProcessEnv; legacy: string[]; args: string[] } {
  let { directory, preload, flags, env } = input
  let nodeOptions = env['NODE_OPTIONS'] ?? ''
  let legacy = listFlagValues(
    [...readNodeOptions(nodeOptions), ...flags],
    LEGACY_LOADER_FLAGS,
  )
  if (legacy.length > 0) {
    return {
      args: ['--require', writeMainThreadPreload(directory, preload), ...flags],
      env: { ...env },
      legacy,
    }
  }
  let placed = placePreload(preload, flags, nodeOptions)
  return {
    env: {
      ...env,
      ...(placed.nodeOptions !== '' && { NODE_OPTIONS: placed.nodeOptions }),
    },
    args: placed.args,
    legacy,
  }
}
