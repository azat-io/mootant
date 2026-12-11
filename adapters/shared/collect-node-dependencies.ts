import path from 'node:path'

import type { UnitEndRecord } from './types/unit-end-record'
import type { UnitRecord } from './types/unit-record'

import { getPackageManifest } from '../../core/files/get-package-manifest'
import { listPackageFiles } from '../../core/files/list-package-files'
import { compareCodeUnits } from '../../core/compare-code-units'
import { BABEL_WORKER_VARIABLE } from './babel-worker-variable'
import { listTsconfigFiles } from './list-tsconfig-files'
import { listLoadedFiles } from './list-loaded-files'

/**
 * Lists what a test file depended on in a test process that reached its end:
 * the test file, the modules the process loaded (`listLoadedFiles`) and the
 * files the test code read that count as inputs (`createInputFilter`), under
 * `node_modules` too, without the files in the directory of mootant's preload;
 * for the directory of each module, the `package.json` files that decide its
 * format (`listPackageFiles`) and, when tsx compiles modules, the
 * `tsconfig.json` files that decide how (`listTsconfigFiles`), but in
 * `node_modules`, where tsx takes none; for a module of an installed package,
 * the `package.json` that decides what an import of the package resolves to
 * (`getPackageManifest`). Each path is the copy that the first test process of
 * the run to list it gave (`cache.paths`): the facts of a round's units keep
 * their lists until the round ends, so lists that share their strings keep a
 * round from filling the heap. A process whose `@babel/register` compiled in a
 * worker thread, which its read of the variable that marks that worker shows
 * (`BABEL_WORKER_VARIABLE`), gets no list: the worker loads Babel's config
 * files, plugins and presets, and the modules they require, where the tracker
 * does not see them, so no list would hold them all.
 *
 * @param input - Records of the process and what to look up.
 * @param input.records - Records of the process, the adapter's own among them.
 * @param input.file - Absolute path of the test file.
 * @param input.preload - Absolute path of mootant's preload.
 * @param input.tsx - Whether the test processes load tsx.
 * @param input.cache - Lists found before by directory and the copy of each
 *   path listed so far, shared by the test files of a run.
 * @returns Absolute paths, sorted, or null when the process did not reach its
 *   end or compiled in Babel's worker thread.
 */
export function collectNodeDependencies(input: {
  cache: {
    tsconfigs: Map<string, string[]>
    packages: Map<string, string[]>
    paths: Map<string, string>
  }
  records: readonly ({ kind: string } | UnitEndRecord | UnitRecord)[]
  preload: string
  file: string
  tsx: boolean
}): string[] | null {
  let { records, cache, file } = input
  let end = (records as readonly (UnitEndRecord | UnitRecord)[]).find(
    record => record.kind === 'end',
  )
  if (end === undefined || end.environment.includes(BABEL_WORKER_VARIABLE)) {
    return null
  }
  let excluded = path.dirname(input.preload) + path.sep
  /**
   * Tells whether a path a record named counts: an absolute one outside the
   * directory of mootant's preload.
   *
   * @param candidate - Path a record named.
   * @returns Whether it counts.
   */
  function counts(candidate: string): boolean {
    return path.isAbsolute(candidate) && !candidate.startsWith(excluded)
  }
  let packages = `${path.sep}node_modules${path.sep}`
  let modules = [file, ...listLoadedFiles(records)].filter(counts)
  let files = new Set([...modules, ...end.files.filter(counts)])
  for (let module of modules) {
    let manifest = getPackageManifest(module)
    if (manifest !== null) {
      files.add(manifest)
    }
  }
  let directories = new Set(modules.map(module => path.dirname(module)))
  for (let directory of directories) {
    for (let found of listPackageFiles(directory, cache.packages)) {
      files.add(found)
    }
    if (input.tsx && !`${directory}${path.sep}`.includes(packages)) {
      for (let found of listTsconfigFiles(directory, cache.tsconfigs)) {
        files.add(found)
      }
    }
  }
  return [...files].toSorted(compareCodeUnits).map(found => {
    let known = cache.paths.get(found)
    if (known === undefined) {
      cache.paths.set(found, found)
    }
    return known ?? found
  })
}
