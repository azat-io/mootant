import type { DryRunRequest } from '../../types/adapter/dry-run-request'

/**
 * Selects the test files a dry run runs: the files of the request as given,
 * else the test files that may load a related file, which are every test file
 * whose modules in its last dry run included one and every test file that never
 * ran, so in the first dry run of a session all of them.
 *
 * @param request - Test files, or related files, of the dry run.
 * @param files - Absolute paths of the session's test files, in order.
 * @param modules - Absolute paths of the modules each test file loaded in its
 *   last dry run, by test file.
 * @returns Absolute paths of the test files to run, in order.
 */
export function selectDryFiles(
  request: Pick<DryRunRequest, 'related' | 'files'>,
  files: readonly string[],
  modules: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  return (
    request.files?.map(entry => entry.file) ??
    files.filter(file => {
      let loaded = modules.get(file)
      return (
        loaded === undefined ||
        request.related.some(related => loaded.has(related))
      )
    })
  )
}
