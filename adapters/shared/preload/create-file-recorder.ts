import type { UnitRecord } from '../types/unit-record'

/**
 * Creates a receiver of files that writes a record of the given kind for each
 * file once, such as every module a thread loads.
 *
 * @param write - Writer of records.
 * @param kind - Kind of the records.
 * @returns Function that takes an absolute path.
 */
export function createFileRecorder(
  write: (record: UnitRecord) => void,
  kind: 'served' | 'load',
): (file: string) => void {
  let seen = new Set<string>()
  return file => {
    if (!seen.has(file)) {
      seen.add(file)
      write({ kind, file })
    }
  }
}
