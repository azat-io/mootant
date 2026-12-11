import path from 'node:path'

import type { CacheInputs } from '../../types/adapter/cache-inputs'

import { getProcessCacheInputs } from '../shared/get-process-cache-inputs'
import { listTsconfigFiles } from '../shared/list-tsconfig-files'
import { listFlagValues } from '../shared/list-flag-values'
import { NODE_FILE_FLAGS } from '../shared/node-file-flags'

/**
 * Lists what every verdict of a node:test session depends on beyond the
 * dependencies of each test file: `package.json` of the root, which holds the
 * test command, `node.config.json`, the files of `--env-file`,
 * `--env-file-if-exists`, `--experimental-config-file` and `--config-file`, the
 * setup files that `NODE_OPTIONS` and the flags load, and, when tsx compiles
 * modules, the `tsconfig.json` files of the root; the filtered flags, the
 * variables the command and the options set, and the hash of `FORCE_COLOR`,
 * which the test processes leave out of what they read; and what every session
 * whose test processes run on Node depends on (`getProcessCacheInputs`): the
 * version of Node, `NODE_OPTIONS`, the variables that change verdicts whether
 * tests read them or not and the hashes of the variables of the test
 * processes.
 *
 * @param input - What the test processes run with.
 * @param input.root - Project root.
 * @param input.version - Version of Node, such as `v22.12.0`.
 * @param input.execArgv - Flags of the test processes, without the preload.
 * @param input.env - Environment variables of the test processes.
 * @param input.set - Variables the command and the options set.
 * @param input.setup - Absolute paths of the setup files that `NODE_OPTIONS`
 *   and the flags load.
 * @param input.tsx - Whether the test processes load tsx.
 * @returns Files, settings and environment hashes for the cache key.
 */
export function getNodeCacheInputs(input: {
  set: Record<string, string>
  setup: readonly string[]
  env: NodeJS.ProcessEnv
  execArgv: string[]
  version: string
  root: string
  tsx: boolean
}): CacheInputs {
  let { execArgv, root } = input
  let files = new Set([
    path.join(root, 'node.config.json'),
    path.join(root, 'package.json'),
    ...input.setup,
  ])
  for (let target of listFlagValues(execArgv, NODE_FILE_FLAGS)) {
    files.add(path.resolve(root, target))
  }
  let tsconfigs = input.tsx ? listTsconfigFiles(root, new Map()) : []
  for (let file of tsconfigs) {
    files.add(file)
  }
  let node = getProcessCacheInputs(input.env, input.version)
  let hashes = node.environment['']!
  return {
    settings: {
      ...node.settings,
      forceColor: hashes['FORCE_COLOR'] ?? null,
      env: input.set,
      execArgv,
    },
    environment: node.environment,
    files: [...files],
  }
}
