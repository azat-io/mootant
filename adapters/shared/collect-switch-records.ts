import type { UnitEndRecord } from './types/unit-end-record'
import type { UnitRecord } from './types/unit-record'

/**
 * Collects the switched files the records of a test process name: those it
 * served, those whose loaded text differed from the original and, when its
 * module hooks run in a thread of their own, those in its `require` cache at
 * the exit.
 *
 * @param records - Records of the process, the adapter's own among them.
 * @param switched - Absolute paths of the switched files.
 * @param found - Receives the paths, each kind in its own set.
 * @param found.mismatched - Switched files whose loaded text differed from the
 *   original.
 * @param found.required - Switched files in the `require` cache of a process
 *   whose module hooks run in a thread of their own.
 * @param found.served - Switched files whose switched text ran.
 */
export function collectSwitchRecords(
  records: readonly ({ kind: string } | UnitEndRecord | UnitRecord)[],
  switched: ReadonlySet<string>,
  found: {
    mismatched: Set<string>
    required: Set<string>
    served: Set<string>
  },
): void {
  let known = records as readonly (UnitEndRecord | UnitRecord)[]
  let async = known.some(
    record => record.kind === 'start' && record.hooks === 'async',
  )
  for (let record of known) {
    if (record.kind === 'served') {
      found.served.add(record.file)
    } else if (record.kind === 'mismatched') {
      found.mismatched.add(record.file)
    } else if (async && record.kind === 'end') {
      for (let module of record.required) {
        if (switched.has(module)) {
          found.required.add(module)
        }
      }
    }
  }
}
