import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import path from 'node:path'

import { readFlagName } from './read-flag-name'

/**
 * Flags that name a Node config file, whose `nodeOptions` Node drops once the
 * environment has `NODE_OPTIONS`.
 */
const CONFIG_FLAGS = new Set([
  '--experimental-default-config-file',
  '--experimental-config-file',
  '--config-file',
])

/**
 * Flags whose value is an env file. Node finds them among its arguments by
 * these words alone, so it loads no file for `--env_file`.
 */
const ENV_FILE_FLAGS = new Set(['--env-file-if-exists', '--env-file'])

/**
 * Reads the `NODE_OPTIONS` that Node takes from the env files of Node flags
 * when the environment has none: that of the last file that sets it, each file
 * read from the root, given after `=` or as the next word, and parsed as Node
 * parses env files (`util.parseEnv`). A file that cannot be read sets nothing.
 * Beside a config file it reads nothing, since `NODE_OPTIONS` in the
 * environment would drop that file's `nodeOptions`.
 *
 * @param root - Project root, where the test processes run.
 * @param flags - Node flags of the test processes.
 * @returns `NODE_OPTIONS` as a variable to go under those of the environment,
 *   or no variable.
 */
export function readEnvironmentFileOptions(
  root: string,
  flags: readonly string[],
): { NODE_OPTIONS?: string } {
  if (flags.some(flag => CONFIG_FLAGS.has(readFlagName(flag)))) {
    return {}
  }
  let variables: NodeJS.Dict<string> = {}
  for (let [index, flag] of flags.entries()) {
    let [name, ...value] = flag.split('=')
    let file = value.length > 0 ? value.join('=') : flags[index + 1]
    if (file !== undefined && ENV_FILE_FLAGS.has(name!)) {
      try {
        variables = {
          ...variables,
          ...parseEnv(readFileSync(path.resolve(root, file), 'utf8')),
        }
      } catch {}
    }
  }
  let nodeOptions = variables['NODE_OPTIONS']
  return nodeOptions === undefined ? {} : { NODE_OPTIONS: nodeOptions }
}
