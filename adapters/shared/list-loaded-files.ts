import type { UnitEndRecord } from './types/unit-end-record'
import type { UnitRecord } from './types/unit-record'

/**
 * Lists the modules a test process loaded: the files its module hooks saw and
 * those in Node's `require` cache at its exit.
 *
 * @param records - Records of the process, the adapter's own among them.
 * @returns Absolute paths.
 */
export function listLoadedFiles(
  records: readonly ({ kind: string } | UnitEndRecord | UnitRecord)[],
): Set<string> {
  let files = new Set<string>()
  for (let record of records as readonly (UnitEndRecord | UnitRecord)[]) {
    if (record.kind === 'load') {
      files.add(record.file)
    } else if (record.kind === 'end') {
      for (let file of record.required) {
        files.add(file)
      }
    }
  }
  return files
}
