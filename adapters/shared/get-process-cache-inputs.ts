import { VERDICT_VARIABLE_PATTERN } from './verdict-variable-pattern'
import { hashEnvironment } from './hash-environment'

/**
 * Lists what every verdict of a session whose test processes run on Node
 * depends on, whatever runs the tests there: as settings, the variables that
 * change verdicts whether tests read them or not (`TZ`, `NODE_ENV`, `LANG`,
 * `LC_*`, `NODE_ICU_DATA`, `NODE_PATH`, `NODE_PRESERVE_SYMLINKS`),
 * `NODE_OPTIONS` and the version of Node; and the hashes of the variables of
 * the test processes.
 *
 * @param environment - Environment variables of the test processes.
 * @param version - Version of Node, such as `v22.12.0`.
 * @returns Settings and environment hashes for the cache key.
 */
export function getProcessCacheInputs(
  environment: NodeJS.ProcessEnv,
  version: string,
): {
  settings: {
    variables: [string, string][]
    nodeOptions: string | null
    version: string
  }
  environment: Record<string, Record<string, string>>
} {
  let hashes = hashEnvironment(environment)
  return {
    settings: {
      variables: Object.entries(hashes).filter(([name]) =>
        VERDICT_VARIABLE_PATTERN.test(name),
      ),
      nodeOptions: environment['NODE_OPTIONS'] ?? null,
      version,
    },
    environment: { '': hashes },
  }
}
