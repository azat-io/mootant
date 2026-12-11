import path from 'node:path'

import type { UnitEndRecord } from '../shared/types/unit-end-record'
import type { UnitRecord } from '../shared/types/unit-record'

import { collectNodeDependencies } from '../shared/collect-node-dependencies'
import { TRANSFORM_CONFIG_NAMES } from '../shared/transform-config-names'
import { compareCodeUnits } from '../../core/compare-code-units'
import { loadsBabelRegister } from './loads-babel-register'

/**
 * Names of Babel's file-relative config files and of its ignore file, which
 * Babel looks for in the directory of each file it compiles and in every
 * directory above it up to the root of the file's package.
 */
const RELATIVE_NAMES = TRANSFORM_CONFIG_NAMES.filter(name =>
  name.startsWith('.babel'),
)

/**
 * Lists what a test file depended on in a Mocha test process that reached its
 * end (`collectNodeDependencies`), without mootant's reporter module, which the
 * session writes to its work directory, so its path changes with every session
 * and would leave no verdict of an earlier run to reuse. That collection gives
 * no list for a process whose `@babel/register` compiled in a worker thread.
 * When the process loaded `@babel/register` in its own thread
 * (`loadsBabelRegister`), it adds Babel's file-relative config files and its
 * ignore file, whether they exist or not, in the directory of each listed
 * `package.json` outside `node_modules`: those are the directories from each
 * loaded module up to the root of its package (`listPackageFiles`), which Babel
 * walks for each file it compiles, as the `tsconfig.json` files are listed when
 * tsx compiles.
 *
 * @param input - Records of the process and what to look up.
 * @param input.records - Records of the process, the adapter's own among them.
 * @param input.file - Absolute path of the test file.
 * @param input.preload - Absolute path of mootant's preload.
 * @param input.tsx - Whether the test processes load tsx.
 * @param input.cache - Lists found before by directory, shared by the test
 *   files of a run.
 * @param input.reporter - Absolute path of mootant's reporter module.
 * @returns Absolute paths, sorted, or null when the process did not reach its
 *   end or compiled in Babel's worker thread.
 */
export function collectMochaDependencies(
  input: Parameters<typeof collectNodeDependencies>[0] & { reporter: string },
): string[] | null {
  let { reporter } = input
  let records = (
    input.records as readonly (UnitEndRecord | UnitRecord)[]
  ).flatMap((record): (UnitEndRecord | UnitRecord)[] => {
    if (record.kind === 'end') {
      return [
        {
          ...record,
          required: record.required.filter(file => file !== reporter),
        },
      ]
    }
    return record.kind === 'load' && record.file === reporter ? [] : [record]
  })
  let dependencies = collectNodeDependencies({ ...input, records })
  if (dependencies === null || !loadsBabelRegister(dependencies)) {
    return dependencies
  }
  let packages = `${path.sep}node_modules${path.sep}`
  let files = new Set(dependencies)
  for (let dependency of dependencies) {
    if (
      path.basename(dependency) === 'package.json' &&
      !dependency.includes(packages)
    ) {
      for (let name of RELATIVE_NAMES) {
        files.add(path.join(path.dirname(dependency), name))
      }
    }
  }
  return [...files].toSorted(compareCodeUnits)
}
